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
// The native host expires a context 5 s after its last message and only
// reports an accepted hotkey in reply to one, so this beat must stay short.
const HEARTBEAT_MS = 2000;
const RECONNECT_MIN_MS = 2000;
const RECONNECT_MAX_MS = 60000;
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
  [MODES_KEY]: {}
};
const BADGES = {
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
let reconnectDelay = RECONNECT_MIN_MS;
let nextConnectAt = 0;
let nativeState = { status: "connecting", error: "" };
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

function scheduleReconnect() {
  nextConnectAt = Date.now() + reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
}

function connect() {
  if (port || Date.now() < nextConnectAt) return;
  nativeState = { status: "connecting", error: "" };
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
    nativePort.onMessage.addListener((message) => {
      if (port !== nativePort) return;
      const contexts = [answered];
      if (!message || message.push !== true) {
        answered = unanswered.shift() || answered;
        contexts.push(answered);
      }
      if (message && message.ok === false) {
        nativeState = { status: "rejected", error: message.error || "unknown" };
        return;
      }
      nativeState = { status: "connected", error: "" };
      reconnectDelay = RECONNECT_MIN_MS;
      enqueue(() => rememberNativeMode(message, contexts)).catch(() => {});
    });
    nativePort.onDisconnect.addListener((disconnected) => {
      // Chromium reports the reason in runtime.lastError, Firefox on the port.
      const error = (disconnected && disconnected.error) || api.runtime.lastError;
      if (port !== nativePort) return;
      nativeState = { status: "error", error: errorText(error, "Native host disconnected") };
      port = null;
      scheduleReconnect();
    });
  } catch (error) {
    nativeState = { status: "error", error: errorText(error, "Native host unavailable") };
    port = null;
    scheduleReconnect();
  }
}

// Until told otherwise the host takes a mode that differs from the last hotkey
// on the same website for a context sent before that hotkey was known, and
// ignores it. We do know it here, so the difference is deliberate (picked in
// the popup, forgotten, another profile state): a new connection starts clean.
function dropStaleHotkey(message) {
  if (!port || !lastHotkey || message.mode === "default"
      || message.hostname !== lastHotkey.hostname || message.mode === lastHotkey.mode) {
    return;
  }
  const old = port;
  port = null;
  nextConnectAt = 0;
  try {
    old.disconnect();
  } catch (_) {
    // Already gone.
  }
}

function send(message, incognito) {
  dropStaleHotkey(message);
  connect();
  if (!port) return;
  try {
    port.postMessage(message);
    sentContexts.push({ hostname: message.hostname, incognito });
  } catch (_) {
    port = null;
    scheduleReconnect();
  }
}

function safeHostnameFromUrl(url) {
  const hostname = VKeyRules.hostnameFromUrl(url);
  // IPv6 literals and names with "_" are rejected by the host; treat them like
  // internal pages instead of sending a context that would only bounce.
  return VKeyRules.isValidHostname(hostname) ? hostname : "";
}

async function getActiveContext() {
  const focusedWindow = await api.windows.getLastFocused();
  if (!focusedWindow) return EMPTY_CONTEXT;
  const [tab] = await api.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab) return EMPTY_CONTEXT;
  if (tab.vivExtData !== undefined) detectedVivaldi = true;
  const hostname = safeHostnameFromUrl(tab.url);
  return {
    hostname,
    focused: Boolean(focusedWindow.focused && hostname),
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

function nativeContext(context) {
  const contextActive = enabled && context.focused;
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
  const status = VKeyRules.statusForContext(enabled, hostname, rules, modesFor(incognito));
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
  quiet(() => action.setTitle({ tabId, title: VKeyI18n.t(language, badge.title, [hostname]) }));
}

async function refreshBadges() {
  if (!action) return;
  await ready;
  try {
    for (const tab of await api.tabs.query({ active: true })) {
      updateBadge(tab.id, safeHostnameFromUrl(tab.url), tab.incognito === true);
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
    context = await getActiveContext();
  } catch (_) {
    context = EMPTY_CONTEXT;
  }
  // A newer publish started while this one was reading the tab: let it win.
  if (sequence !== publishSequence) return;
  send(nativeContext(context), context.incognito);
  updateBadge(context.tabId, context.hostname, context.incognito);
}

function stateChanged() {
  return Promise.all([publishActiveContext(), refreshBadges()]);
}

function modesArea() {
  return persistModes ? api.storage.local : api.storage.session;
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
async function rememberNativeMode(message, contexts) {
  await ready;
  const mode = VKeyRules.modeFromNativeMessage(message);
  if (!mode) return;

  const eventHostname = VKeyRules.normalizeHostname(message.hostname);
  if (!VKeyRules.isValidHostname(eventHostname)) return;
  // No await between here and the new mode being in memory, or a heartbeat
  // could mistake the old mode for a deliberate change.
  lastHotkey = { hostname: eventHostname, mode };
  if (!enabled) return;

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
}

async function forgetModes(hostname) {
  await ready;
  if (hostname === null) {
    await savePrivateModes({});
    await saveModes({});
    return;
  }
  const target = VKeyRules.normalizeHostname(hostname);
  const without = (modes) => {
    const next = { ...modes };
    delete next[target];
    return next;
  };
  await savePrivateModes(without(privateModes));
  await saveModes(without(domainModes));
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
  let changed = false;
  try {
    const remote = await readSyncRules();
    let next = rules;
    if (remote && !same(remote, rules)) {
      if (syncBase && same(rules, syncBase)) next = remote;
      else if (!syncBase || !same(remote, syncBase)) {
        next = VKeyRules.normalizeRules([...remote, ...rules]);
      }
    }
    if (!same(next, rules)) {
      rules = next;
      changed = true;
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
  return changed;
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
    // A settings write can be what woke the worker, in which case loadState
    // has already read the new value. Compare the change's own old and new
    // values, never the in-memory copy, to see that something switched.
    if (changes.persistModes) {
      const next = changes.persistModes.newValue === true;
      persistModes = next;
      if (next !== (changes.persistModes.oldValue === true)) {
        // Move the remembered modes so only one storage area ever holds them.
        const from = next ? api.storage.session : api.storage.local;
        const to = next ? api.storage.local : api.storage.session;
        const stored = await from.get({ [MODES_KEY]: {} });
        const moved = VKeyRules.normalizeDomainModes(stored[MODES_KEY]);
        dirty = dirty || !same(moved, domainModes);
        domainModes = moved;
        await to.set({ [MODES_KEY]: moved });
        await from.remove(MODES_KEY);
      }
    }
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
    const next = VKeyRules.normalizeDomainModes(changes[MODES_KEY].newValue);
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
  const context = await getActiveContext();
  if (!context.hostname) return;
  const scope = VKeyRules.defaultScope(context.hostname, rules);
  const route = VKeyRules.nextRoute(VKeyRules.routeForHostname(context.hostname, rules));
  await api.storage.local.set({
    rules: VKeyRules.applyRoute(rules, context.hostname, scope, route)
  });
}

async function loadState() {
  const [stored, session] = await Promise.all([
    api.storage.local.get(LOCAL_DEFAULTS),
    api.storage.session.get({ [MODES_KEY]: {}, [PRIVATE_MODES_KEY]: {} })
  ]);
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
  domainModes = VKeyRules.normalizeDomainModes((persistModes ? stored : session)[MODES_KEY]);
  privateModes = VKeyRules.normalizeDomainModes(session[PRIVATE_MODES_KEY]);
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
api.windows.onFocusChanged.addListener(() => {
  publishActiveContext();
});
api.windows.onRemoved.addListener(() => {
  enqueue(forgetClosedIncognito).catch(() => {});
});
api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return undefined;
  if (message.type === "get-native-status") {
    if (!port) {
      // Someone is looking at the popup: retry now instead of waiting out the
      // backoff. The popup asks again shortly and sees the result.
      reconnectDelay = RECONNECT_MIN_MS;
      nextConnectAt = 0;
      publishActiveContext();
    }
    sendResponse(nativeState);
    return undefined;
  }
  const hostname = String(message.hostname || "");
  const tasks = {
    "set-mode": () => setMode(hostname, message.mode, message.incognito === true),
    "forget-mode": () => forgetModes(hostname),
    "forget-all-modes": () => forgetModes(null)
  };
  if (Object.prototype.hasOwnProperty.call(tasks, message.type)) {
    enqueue(tasks[message.type]).then(
      () => sendResponse({ ok: true }),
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
  if (port || Date.now() >= nextConnectAt) publishActiveContext();
  // A browser left open for days still gets its daily check.
  if (Date.now() >= nextUpdateCheckAt) checkForUpdate();
}, HEARTBEAT_MS);
