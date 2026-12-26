// SPDX-License-Identifier: GPL-3.0-only
// Chromium MV3 runs this as a service worker; Firefox MV3 runs it as an event
// page and loads rules.js and i18n.js first through background.scripts.
if (typeof importScripts === "function" && typeof VKeyRules === "undefined") {
  importScripts("rules.js", "i18n.js");
}

const api = globalThis.browser || globalThis.chrome;
const action = api.action || api.browserAction || null;
const HOST_NAME = "io.github.phatmt97.vkey";
const MODES_KEY = "domainModes";
// Modes learned in incognito tabs. Only ever in storage.session, which stays
// in memory, so those hostnames never reach the disk.
const PRIVATE_MODES_KEY = "privateModes";
// The state of the native connection, for the popup and the options page. In
// storage.session it outlives this worker, so a missing host stays reported as
// missing when the worker restarts.
const NATIVE_STATE_KEY = "nativeState";
// The native host expires a context 5 s after its last message, and an older
// one only reports an accepted hotkey in reply to one, so this beat must stay
// short.
const HEARTBEAT_MS = 2000;
const RECONNECT_MIN_MS = 2000;
const RECONNECT_MAX_MS = 60000;
// Chromium sends no event when a bubble (this popup, tab search, a permission
// prompt) closes and the page has the focus again. Waiting for the heartbeat
// would leave the page without its mode for up to 2 s, so look more often for
// the first 10 s after the focus is gone.
const FOCUS_RECHECK_MS = 250;
const FOCUS_RECHECKS = 40;
const RELEASES_API = "https://api.github.com/repos/phatMT97/VKey-Browser/releases/latest";
const UPDATE_CHECK_MS = 24 * 60 * 60 * 1000;
const UPDATE_RETRY_MS = 60 * 60 * 1000;
const EMPTY_CONTEXT = Object.freeze({
  hostname: "", focused: false, tabId: null, incognito: false
});
const LOCAL_DEFAULTS = {
  enabled: true,
  rules: [],
  persistModes: false,
  defaultMode: "default",
  syncRules: false,
  language: VKeyI18n.DEFAULT_LANGUAGE,
  syncError: "",
  syncBase: null,
  updateNextCheckAt: 0,
  [MODES_KEY]: null
};
const BADGES = {
  "problem": { text: "!", color: "#d93025", textColor: "#ffffff", title: "titleProblem" },
  "off": { text: "OFF", color: "#6b7280", textColor: "#ffffff", title: "titleOff" },
  "none": { text: "", title: "titleNone" },
  "hard-english": { text: "EN", color: "#fe5a46", textColor: "#202842", title: "titleHardEnglish" },
  "tsf": { text: "TSF", color: "#fe5a46", textColor: "#202842", title: "titleTsf" },
  "vietnamese": { text: "V", color: "#222b48", textColor: "#ffffff", title: "titleVietnamese" },
  "english": { text: "E", color: "#222b48", textColor: "#ffffff", title: "titleEnglish" }
};

let port = null;
// Contexts sent on the current port that the host has not answered yet.
let sentContexts = [];
// The last hotkey event received on the current port.
let lastHotkey = null;
// The last message sent on the current port, as JSON.
let lastSent = "";
let reconnectDelay = RECONNECT_MIN_MS;
let lastConnectAt = 0;
let nextConnectAt = 0;
// status: connecting | connected | rejected | error. Changes only once a new
// attempt has an outcome, so quiet retries do not make it flicker.
let nativeState = { status: "connecting", error: "" };
let focusRechecks = 0;
let focusTimer = null;
let enabled = true;
let rules = VKeyRules.normalizeRules([]);
let domainModes = VKeyRules.normalizeDomainModes({});
let privateModes = VKeyRules.normalizeDomainModes({});
let persistModes = false;
let defaultMode = "default";
let syncRules = false;
let syncError = "";
// The rule list this device and storage.sync last agreed on, or null.
let syncBase = null;
let language = VKeyI18n.DEFAULT_LANGUAGE;
let nextUpdateCheckAt = 0;
let publishSequence = 0;
let detectedVivaldi = false;
// Everything that changes state runs through this chain, one step at a time.
let work = Promise.resolve();
const badgeCache = new Map();

function enqueue(task) {
  const result = work.then(task);
  work = result.catch(() => {});
  return result;
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function errorText(error, fallback) {
  return error && error.message ? error.message : (error ? String(error) : fallback);
}

// The host matches this name against the foreground process, so a wrong guess
// silently disables routing. Brave, Vivaldi and Cốc Cốc send Chrome's user
// agent: brands, the Vivaldi-only tab field and the chrome.coccoc extension
// namespace identify them instead.
function browserExe() {
  const ua = String(navigator.userAgent || "").toLowerCase();
  const brands = navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)
    ? navigator.userAgentData.brands.map((item) => String(item && item.brand).toLowerCase())
    : [];
  const hasBrand = (name) => brands.some((brand) => brand.includes(name));
  if (ua.includes("firefox/")) return "firefox.exe";
  if (ua.includes("edg/") || hasBrand("microsoft edge")) return "msedge.exe";
  if (navigator.brave || ua.includes("brave/") || hasBrand("brave")) return "brave.exe";
  if (detectedVivaldi || ua.includes("vivaldi/") || hasBrand("vivaldi")) return "vivaldi.exe";
  if (ua.includes("opr/") || hasBrand("opera")) return "opera.exe";
  const hasCocCocApi = [api, globalThis.chrome].some((ns) => ns && ns.coccoc !== undefined);
  if (hasCocCocApi || ua.includes("coc_coc_browser/")) return "browser.exe";
  return "chrome.exe";
}

function setNativeState(status, error = "") {
  const next = { status, error };
  if (same(next, nativeState)) return;
  nativeState = next;
  api.storage.session.set({ [NATIVE_STATE_KEY]: next }).catch(() => {});
  refreshBadges();
}

function connectionLost(error, fallback) {
  port = null;
  setNativeState("error", errorText(error, fallback));
  nextConnectAt = Date.now() + reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
}

// A wait longer than the longest delay means the clock was set back.
function mayConnect() {
  const wait = nextConnectAt - Date.now();
  return wait <= 0 || wait > RECONNECT_MAX_MS;
}

function connect() {
  if (port || !mayConnect()) return;
  lastConnectAt = Date.now();
  try {
    const nativePort = api.runtime.connectNative(HOST_NAME);
    port = nativePort;
    // The host answers every message once, in order, and an answer carries the
    // hotkey pressed since the previous one, i.e. under the previous context.
    // Newer hosts also push that event on its own as soon as it happens, which
    // is always under the last answered context.
    const unanswered = [];
    let answered = null;
    sentContexts = unanswered;
    lastHotkey = null;
    lastSent = "";
    nativePort.onMessage.addListener((message) => {
      if (port !== nativePort) return;
      const contexts = [answered];
      const context = message && message.push === true ? null : unanswered.shift();
      if (message && message.ok === false) {
        // The host keeps the context it accepted before this one.
        setNativeState("rejected", String(message.error || "unknown"));
        return;
      }
      if (context) {
        answered = context;
        contexts.push(context);
      }
      setNativeState("connected");
      reconnectDelay = RECONNECT_MIN_MS;
      const mode = VKeyRules.modeFromNativeMessage(message);
      if (mode) enqueue(() => rememberNativeMode(mode, message.hostname, contexts)).catch(() => {});
    });
    nativePort.onDisconnect.addListener((disconnected) => {
      // Chromium reports the reason in runtime.lastError, Firefox on the port.
      const error = (disconnected && disconnected.error) || api.runtime.lastError;
      if (port === nativePort) connectionLost(error, "Native host disconnected");
    });
  } catch (error) {
    connectionLost(error, "Native host unavailable");
  }
}

// Until told otherwise the host takes a mode that differs from the last hotkey
// on the same website for a context sent before that hotkey was known, and
// ignores it. We do know it here, so the difference is deliberate (picked in
// the popup, forgotten, another profile state): a new connection starts clean.
// Returns true when the connection was dropped.
function dropStaleHotkey(hostname, mode) {
  if (!port || !lastHotkey || mode === "default"
      || hostname !== lastHotkey.hostname || mode === lastHotkey.mode) {
    return false;
  }
  const old = port;
  port = null;
  nextConnectAt = 0;
  try {
    old.disconnect();
  } catch (_) {
    // Already gone.
  }
  return true;
}

function send(message, incognito) {
  dropStaleHotkey(message.hostname, message.mode);
  connect();
  if (!port) return;
  // Only a focused context expires in the host or can bring back a hotkey, so
  // "nothing to route" is said once and not on every beat.
  const text = JSON.stringify(message);
  if (!message.focused && text === lastSent) return;
  try {
    port.postMessage(message);
    lastSent = text;
    sentContexts.push({ hostname: message.hostname, incognito });
  } catch (error) {
    connectionLost(error, "Native host disconnected");
  }
}

// The tab in front of the user, or EMPTY_CONTEXT while the browser is not.
async function getActiveContext() {
  const focusedWindow = await api.windows.getLastFocused();
  if (!focusedWindow || !focusedWindow.focused) return EMPTY_CONTEXT;
  const [tab] = await api.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab) return { ...EMPTY_CONTEXT, focused: true };
  if (tab.vivExtData !== undefined) detectedVivaldi = true;
  return {
    hostname: VKeyRules.siteForTab(tab),
    focused: true,
    tabId: tab.id === undefined ? null : tab.id,
    incognito: tab.incognito === true
  };
}

// Incognito tabs start from the normal modes; what they learn stays private.
function modesFor(incognito) {
  return incognito
    ? VKeyRules.normalizeDomainModes({ ...domainModes, ...privateModes })
    : domainModes;
}

// Every website is routed. The browser's own pages are only once something is
// set for them; until then VKey works there as if there were no extension.
function isRouted({ hostname, incognito }) {
  if (hostname !== VKeyRules.INTERNAL_HOSTNAME) return hostname !== "";
  return VKeyRules.matchRule(hostname, rules) !== null
    || VKeyRules.modeForHostname(hostname, modesFor(incognito)) !== "default";
}

function nativeContext(context) {
  const contextActive = enabled && context.focused && isRouted(context);
  const resolved = contextActive
    ? VKeyRules.contextForHostname(
      true, context.hostname, rules, modesFor(context.incognito), defaultMode)
    : { route: "default", mode: "default" };
  return {
    protocol: VKeyRules.NATIVE_PROTOCOL,
    browser: browserExe(),
    // Nothing is routed while paused or unfocused, so no hostname leaves.
    hostname: contextActive ? context.hostname : "",
    route: resolved.route,
    mode: resolved.mode,
    focused: contextActive
  };
}

function updateBadge(tabId, hostname, incognito) {
  if (!action || tabId === null || tabId === undefined) return;
  const failing = nativeState.status === "error" || nativeState.status === "rejected";
  const status = enabled && failing
    ? "problem"
    : VKeyRules.statusForContext(enabled, hostname, rules, modesFor(incognito));
  const signature = `${status}|${hostname}|${language}`;
  if (badgeCache.get(tabId) === signature) return;
  badgeCache.set(tabId, signature);
  const badge = BADGES[status];
  const quiet = (call) => {
    try {
      const pending = call();
      if (pending && typeof pending.catch === "function") {
        pending.catch(() => badgeCache.delete(tabId));
      }
    } catch (_) {
      badgeCache.delete(tabId);
    }
  };
  quiet(() => action.setBadgeText({ tabId, text: badge.text }));
  if (badge.text) {
    quiet(() => action.setBadgeBackgroundColor({ tabId, color: badge.color }));
    if (typeof action.setBadgeTextColor === "function") {
      quiet(() => action.setBadgeTextColor({ tabId, color: badge.textColor }));
    }
  }
  const site = VKeyI18n.siteName(language, hostname);
  quiet(() => action.setTitle({ tabId, title: VKeyI18n.t(language, badge.title, [site]) }));
}

async function refreshBadges() {
  if (!action) return;
  await ready;
  try {
    for (const tab of await api.tabs.query({ active: true })) {
      updateBadge(tab.id, VKeyRules.siteForTab(tab), tab.incognito === true);
    }
  } catch (_) {
    // Badges are cosmetic; the next tab event retries.
  }
}

async function publishActiveContext() {
  await ready;
  const sequence = ++publishSequence;
  let context = EMPTY_CONTEXT;
  try {
    // Nothing is routed while paused, whichever tab is open.
    if (enabled) context = await getActiveContext();
  } catch (_) {
    context = EMPTY_CONTEXT;
  }
  // A newer publish started while this one was reading the tab: let it win.
  if (sequence !== publishSequence) return;
  send(nativeContext(context), context.incognito);
  updateBadge(context.tabId, context.hostname, context.incognito);
  clearTimeout(focusTimer);
  if (context.focused) {
    focusRechecks = FOCUS_RECHECKS;
  } else if (enabled && port && focusRechecks > 0) {
    focusRechecks -= 1;
    focusTimer = setTimeout(publishActiveContext, FOCUS_RECHECK_MS);
  }
}

function stateChanged() {
  return Promise.all([publishActiveContext(), refreshBadges()]);
}

function modesArea() {
  return persistModes ? api.storage.local : api.storage.session;
}

// Only one storage area ever holds the remembered modes: called when the
// setting has changed to the other one.
async function moveModes() {
  await modesArea().set({ [MODES_KEY]: domainModes });
  await (persistModes ? api.storage.session : api.storage.local).remove(MODES_KEY);
}

async function saveModes(next) {
  const normalized = VKeyRules.normalizeDomainModes(next);
  if (same(normalized, domainModes)) return;
  domainModes = normalized;
  await modesArea().set({ [MODES_KEY]: domainModes });
  await stateChanged();
}

async function savePrivateModes(next) {
  const normalized = VKeyRules.normalizeDomainModes(next);
  if (same(normalized, privateModes)) return;
  privateModes = normalized;
  await api.storage.session.set({ [PRIVATE_MODES_KEY]: privateModes });
  await stateChanged();
}

// Incognito forgets everything once its last window is gone; so do we.
async function forgetClosedIncognito() {
  await ready;
  if (!Object.keys(privateModes).length) return;
  const windows = await api.windows.getAll();
  if (!windows.some((item) => item.incognito)) await savePrivateModes({});
}

// contexts: the ones the hotkey can belong to, most likely first.
async function rememberNativeMode(mode, hostname, contexts) {
  await ready;
  const eventHostname = VKeyRules.normalizeHostname(hostname);
  if (!VKeyRules.isValidHostname(eventHostname)) return;
  // No await between here and the new mode being in memory, or a heartbeat
  // could mistake the old mode for a deliberate change.
  lastHotkey = { hostname: eventHostname, mode };

  // The host only reports hotkeys pressed while a context was active, so this
  // one counts even if routing was paused before the report got here.
  // Configured English is a hard rule, equivalent to a hard app exclusion:
  // hotkeys must not overwrite the remembered soft state for this hostname.
  // The host includes the hostname captured with the hotkey so a quick tab
  // switch after the key press cannot attribute the event to the next tab.
  if (VKeyRules.routeForHostname(eventHostname, rules) === "english") return;
  const source = contexts.find((context) => context && context.hostname === eventHostname);
  const incognito = Boolean(source && source.incognito);
  if (VKeyRules.modeForHostname(eventHostname, modesFor(incognito)) === mode) return;

  if (incognito) await savePrivateModes({ ...privateModes, [eventHostname]: mode });
  else await saveModes({ ...domainModes, [eventHostname]: mode });
}

// The popup and the options page set a mode without the hotkey.
async function setMode(hostname, mode, incognito) {
  await ready;
  const target = VKeyRules.normalizeHostname(hostname);
  if (!VKeyRules.isValidHostname(target) || VKeyRules.normalizeMode(mode) === "default") {
    throw new Error("invalid mode");
  }
  if (incognito) await savePrivateModes({ ...privateModes, [target]: mode });
  else await saveModes({ ...domainModes, [target]: mode });
  // Starting the host takes a moment. Do it while the popup is still open, so
  // the page gets its new mode as soon as it has the focus back.
  if (dropStaleHotkey(target, mode)) await publishActiveContext();
}

// Forgets one website, or all of them for null. The answer holds what is gone,
// for restoreModes().
async function forgetModes(hostname) {
  await ready;
  const target = hostname === null ? null : VKeyRules.normalizeHostname(hostname);
  const split = (modes) => {
    const gone = {};
    const kept = {};
    for (const [name, mode] of Object.entries(modes)) {
      (target === null || name === target ? gone : kept)[name] = mode;
    }
    return { gone, kept };
  };
  const normal = split(domainModes);
  const hidden = split(privateModes);
  await savePrivateModes(hidden.kept);
  await saveModes(normal.kept);
  return { forgotten: { normal: normal.gone, private: hidden.gone } };
}

// What was remembered again in the meantime is newer and stays.
async function restoreModes(forgotten) {
  await ready;
  const { normal, private: hidden } = forgotten || {};
  await savePrivateModes({ ...hidden, ...privateModes });
  await saveModes({ ...normal, ...domainModes });
  await forgetClosedIncognito();
}

// What is stored now. The copy in memory follows a moment after an edit made in
// the popup or the options page.
async function readRules() {
  const stored = await api.storage.local.get({ rules: [] });
  return VKeyRules.normalizeRules(stored.rules);
}

async function setSyncError(text) {
  if (text === syncError) return;
  syncError = text;
  await api.storage.local.set({ syncError });
}

async function readSyncRules() {
  const stored = await api.storage.sync.get({ rules: null });
  return Array.isArray(stored.rules) ? VKeyRules.normalizeRules(stored.rules) : null;
}

// Brings this device and storage.sync into agreement. Changes can be missed
// in both directions (the browser was closed, the worker was asleep), so this
// compares both sides with the list they last agreed on instead of trusting
// whichever change event happened to arrive:
//   only the other device changed -> take its list
//   only this device changed      -> publish ours
//   both changed, or first sync   -> keep the union, this device winning ties
// Returns true when the local rules changed.
async function reconcileSync() {
  if (!syncRules || !api.storage.sync) return false;
  const before = rules;
  try {
    const remote = await readSyncRules();
    // Read after that wait, or an edit made during it would be overwritten.
    rules = await readRules();
    let next = rules;
    if (remote && !same(remote, rules)) {
      if (syncBase && same(rules, syncBase)) next = remote;
      else if (!syncBase || !same(remote, syncBase)) {
        next = VKeyRules.normalizeRules([...remote, ...rules]);
      }
    }
    if (!same(next, rules)) {
      rules = next;
      await api.storage.local.set({ rules });
    }
    if (!remote || !same(next, remote)) await api.storage.sync.set({ rules: next });
    if (!syncBase || !same(next, syncBase)) {
      syncBase = next;
      await api.storage.local.set({ syncBase });
    }
    await setSyncError("");
  } catch (error) {
    // Typically the 8 KB per-item quota: keep working locally and say so.
    await setSyncError(errorText(error, "storage.sync"));
  }
  return !same(rules, before);
}

async function handleStorageChange(changes, area) {
  await ready;
  let dirty = false;
  if (area === "local") {
    if (changes.enabled) {
      const next = changes.enabled.newValue !== false;
      dirty = dirty || next !== enabled;
      enabled = next;
    }
    if (changes.language) {
      const next = VKeyI18n.normalizeLanguage(changes.language.newValue);
      dirty = dirty || next !== language;
      language = next;
    }
    if (changes.defaultMode) {
      const next = VKeyRules.normalizeMode(changes.defaultMode.newValue);
      dirty = dirty || next !== defaultMode;
      defaultMode = next;
    }
    if (changes.rules) {
      const next = VKeyRules.normalizeRules(changes.rules.newValue);
      if (!same(next, rules)) {
        rules = next;
        dirty = true;
      }
      dirty = (await reconcileSync()) || dirty;
    }
    if (changes.persistModes) {
      const next = changes.persistModes.newValue === true;
      // A switch that woke the worker has been dealt with in loadState.
      if (next !== persistModes) {
        persistModes = next;
        await moveModes();
      }
    }
    // Here loadState has only read the new value, so compare the change's own
    // old and new values to see that something switched.
    if (changes.syncRules) {
      const next = changes.syncRules.newValue === true;
      syncRules = next;
      if (next !== (changes.syncRules.oldValue === true)) {
        if (next) {
          dirty = (await reconcileSync()) || dirty;
        } else {
          // Forget the agreement so turning sync back on merges again.
          syncBase = null;
          await api.storage.local.remove("syncBase");
          await setSyncError("");
        }
      }
    }
  } else if (area === "sync") {
    if (changes.rules) dirty = (await reconcileSync()) || dirty;
  }
  if (changes[MODES_KEY] && area === (persistModes ? "local" : "session")) {
    // What is stored now, not what the event carries: another mode may have
    // been saved while the event was waiting its turn.
    const stored = await modesArea().get({ [MODES_KEY]: {} });
    const next = VKeyRules.normalizeDomainModes(stored[MODES_KEY]);
    if (!same(next, domainModes)) {
      domainModes = next;
      dirty = true;
    }
  }
  if (dirty) await stateChanged();
}

// An unpacked or self-hosted install never updates itself, so ask GitHub for
// the latest release tag about once a day and store it. The popup and the
// options page compare it with the running version and show a link; nothing
// is downloaded or installed. The request carries no data of the user's.
async function checkForUpdate() {
  await ready;
  const now = Date.now();
  if (now < nextUpdateCheckAt) return;
  // Claimed before the request so the heartbeat cannot start a second one.
  nextUpdateCheckAt = now + UPDATE_RETRY_MS;
  const found = {};
  try {
    const response = await fetch(RELEASES_API);
    // Any answer, even "no release yet" or a rate limit, waits a full day;
    // only a request that never got through is retried sooner.
    nextUpdateCheckAt = now + UPDATE_CHECK_MS;
    if (response.ok) {
      const release = await response.json();
      const version = VKeyRules.versionFromTag(release && release.tag_name);
      if (version) found.latestVersion = version;
    }
  } catch (_) {
    // Offline or blocked: the hourly retry set above stands.
  }
  try {
    await api.storage.local.set({ ...found, updateNextCheckAt: nextUpdateCheckAt });
  } catch (_) {
    // Not stored: the next worker start simply checks again.
  }
}

async function cycleRouteForActiveTab() {
  await ready;
  // While paused the badge says OFF whatever the rule is, so a press would
  // change a rule without anyone noticing.
  if (!enabled) return;
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  const hostname = VKeyRules.siteForTab(tab);
  if (!hostname) return;
  const current = await readRules();
  const scope = VKeyRules.defaultScope(hostname, current);
  const route = VKeyRules.nextRoute(VKeyRules.routeForHostname(hostname, current));
  await api.storage.local.set({ rules: VKeyRules.applyRoute(current, hostname, scope, route) });
}

async function loadState() {
  const [stored, session] = await Promise.all([
    api.storage.local.get(LOCAL_DEFAULTS),
    api.storage.session.get({
      [MODES_KEY]: null, [PRIVATE_MODES_KEY]: {}, [NATIVE_STATE_KEY]: nativeState
    })
  ]);
  nativeState = session[NATIVE_STATE_KEY];
  enabled = stored.enabled !== false;
  rules = VKeyRules.normalizeRules(stored.rules);
  persistModes = stored.persistModes === true;
  defaultMode = VKeyRules.normalizeMode(stored.defaultMode);
  syncRules = stored.syncRules === true;
  syncError = typeof stored.syncError === "string" ? stored.syncError : "";
  syncBase = Array.isArray(stored.syncBase) ? VKeyRules.normalizeRules(stored.syncBase) : null;
  language = VKeyI18n.normalizeLanguage(stored.language);
  // Capped so a clock that was once set far ahead cannot postpone the check.
  nextUpdateCheckAt = Math.min(Number(stored.updateNextCheckAt) || 0, Date.now() + UPDATE_CHECK_MS);
  privateModes = VKeyRules.normalizeDomainModes(session[PRIVATE_MODES_KEY]);
  const [current, previous] = persistModes ? [stored, session] : [session, stored];
  domainModes = VKeyRules.normalizeDomainModes({ ...previous[MODES_KEY], ...current[MODES_KEY] });
  // The setting was switched while no worker was running to move them.
  if (previous[MODES_KEY] !== null) await moveModes();
}

// Tab events can wake the worker before storage has been read. Every publish
// waits for this, so a hard rule is never briefly reported as "default".
const ready = loadState().catch(() => {});

// Registered only so browser start and install/update wake the worker; the
// top-level code below does the actual initialization on every start.
api.runtime.onInstalled.addListener(() => {});
api.runtime.onStartup.addListener(() => {});
api.tabs.onActivated.addListener(() => {
  publishActiveContext();
  refreshBadges();
});
api.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && !change.status) return;
  // Navigation resets a tab's badge in the browser; forget ours as well.
  badgeCache.delete(tabId);
  if (tab && tab.active === false) return;
  publishActiveContext();
  refreshBadges();
});
if (api.tabs.onRemoved) {
  api.tabs.onRemoved.addListener((tabId) => badgeCache.delete(tabId));
}
api.windows.onFocusChanged.addListener((windowId) => {
  // The user may be coming back from switching browser support on in VKey: do
  // not make them wait out a long delay.
  if (windowId !== api.windows.WINDOW_ID_NONE) {
    nextConnectAt = Math.min(nextConnectAt, lastConnectAt + RECONNECT_MIN_MS);
  }
  publishActiveContext();
});
api.windows.onRemoved.addListener(() => {
  enqueue(forgetClosedIncognito).catch(() => {});
});
// The popup keeps this connection for as long as it is open.
api.runtime.onConnect.addListener((popup) => {
  // Fetches a hotkey that an older host has not reported yet, before anything
  // chosen in the popup could be mistaken for the earlier of the two.
  publishActiveContext();
  popup.onDisconnect.addListener(() => {
    // The page gets the focus back a moment later.
    focusRechecks = FOCUS_RECHECKS;
    publishActiveContext();
  });
});
api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return undefined;
  if (message.type === "get-native-status") {
    // The question itself may have started this worker. Answering before the
    // stored state is back would claim "connecting", and a retry that fails
    // like the last one would never correct it.
    ready.then(() => {
      if (!port) {
        // Someone is looking at the connection: retry now instead of waiting
        // out the delay. The outcome reaches them through storage.session.
        reconnectDelay = RECONNECT_MIN_MS;
        nextConnectAt = 0;
        publishActiveContext();
      }
      sendResponse(nativeState);
    });
    return true;
  }
  const hostname = String(message.hostname || "");
  const tasks = {
    "set-mode": () => setMode(hostname, message.mode, message.incognito === true),
    "forget-mode": () => forgetModes(hostname),
    "forget-all-modes": () => forgetModes(null),
    "restore-modes": () => restoreModes(message.forgotten)
  };
  if (Object.prototype.hasOwnProperty.call(tasks, message.type)) {
    enqueue(tasks[message.type]).then(
      (result) => sendResponse({ ok: true, ...result }),
      (error) => sendResponse({ ok: false, error: errorText(error, "failed") })
    );
    return true;
  }
  return undefined;
});
api.storage.onChanged.addListener((changes, area) => {
  enqueue(() => handleStorageChange(changes, area)).catch(() => {});
});
if (api.commands && api.commands.onCommand) {
  api.commands.onCommand.addListener((command) => {
    if (command === "cycle-route") enqueue(cycleRouteForActiveTab).catch(() => {});
  });
}

ready.then(stateChanged);
// Another device may have changed the synced rules while this one was closed.
ready.then(() => enqueue(async () => {
  if (await reconcileSync()) await stateChanged();
})).catch(() => {});
checkForUpdate();
setInterval(() => {
  // With no host and the backoff still running there is nothing to send, and
  // skipping the tick lets an idle worker go back to sleep.
  if (port || mayConnect()) publishActiveContext();
  // A browser left open for days still gets its daily check.
  if (Date.now() >= nextUpdateCheckAt) checkForUpdate();
}, HEARTBEAT_MS);
