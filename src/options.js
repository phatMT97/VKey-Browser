// SPDX-License-Identifier: GPL-3.0-only
const MAX_IMPORT_BYTES = 1024 * 1024;
const SEARCH_THRESHOLD = 6;
const TOAST_MS = 6000;
const { INTERNAL_HOSTNAME } = VKeyRules;

let rules = VKeyRules.normalizeRules([]);
let settings = {
  enabled: true, persistModes: false, defaultMode: "default", syncRules: false, syncError: ""
};
let modes = VKeyRules.normalizeDomainModes({});
let shortcut = "";
// Reverts the action that the message on screen is about, or null.
let undo = null;
let toastTimer = null;
// The control in the page that had the focus last. It gets it back when the
// message at the bottom takes away the button that has it now.
let lastFocus = null;
// What each row of a list shows, to leave rows alone that have not changed.
const rowViews = new WeakMap();

async function loadState() {
  const [stored, session] = await Promise.all([
    api.storage.local.get({
      enabled: true,
      rules: [],
      persistModes: false,
      defaultMode: "default",
      syncRules: false,
      syncError: "",
      language: VKeyI18n.DEFAULT_LANGUAGE,
      latestVersion: "",
      [MODES_KEY]: {}
    }),
    api.storage.session.get({ [MODES_KEY]: {}, [NATIVE_STATE_KEY]: nativeState })
  ]);
  modes = VKeyRules.normalizeDomainModes((stored.persistModes === true ? stored : session)[MODES_KEY]);
  rules = VKeyRules.normalizeRules(stored.rules);
  language = VKeyI18n.normalizeLanguage(stored.language);
  latestVersion = stored.latestVersion;
  nativeState = session[NATIVE_STATE_KEY];
  settings = {
    enabled: stored.enabled !== false,
    persistModes: stored.persistModes === true,
    defaultMode: VKeyRules.normalizeMode(stored.defaultMode),
    syncRules: stored.syncRules === true,
    syncError: typeof stored.syncError === "string" ? stored.syncError : ""
  };
}

// A message with an undo stays until the next one: nobody should have to race
// a timer to get their data back.
function say(text, revert = null) {
  const { activeElement } = document;
  undo = revert;
  // Written even when the text is the same, so that doing something again is
  // read out again.
  $("#status").textContent = text;
  $("#toast").classList.toggle("visible", Boolean(text));
  $("#undo").hidden = !revert;
  $("#dismiss").hidden = !text;
  if (activeElement.hidden && activeElement.closest("#toast")) {
    const shown = lastFocus && lastFocus.getClientRects().length > 0;
    (shown ? lastFocus : $("#hostname-input")).focus({ preventScroll: true });
  }
  clearTimeout(toastTimer);
  if (text && !revert) toastTimer = setTimeout(() => say(""), TOAST_MS);
}

// Rules are always changed from what is stored right now. The popup, the
// keyboard shortcut and sync can all write while this page stays open.
// Returns a function that reverts the change.
async function changeRules(change) {
  const stored = await api.storage.local.get({ rules: [] });
  const before = VKeyRules.normalizeRules(stored.rules);
  const after = VKeyRules.normalizeRules(change(before));
  await api.storage.local.set({ rules: after });
  rules = after;
  return () => changeRules((current) => VKeyRules.revertRules(current, before, after));
}

function setRule(hostname, route) {
  return changeRules((current) => current
    .filter((item) => item.hostname !== hostname)
    .concat({ hostname, route }));
}

async function forget(message) {
  const { forgotten } = await askBackground(message);
  await loadState();
  return async () => {
    await askBackground({ type: "restore-modes", forgotten });
    await loadState();
  };
}

function createRow(hostname) {
  const row = document.createElement("li");
  row.className = "rule";
  row.dataset.hostname = hostname;
  const button = document.createElement("button");
  button.type = "button";
  row.append(document.createElement("span"), document.createElement("select"), button);
  return row;
}

function fillRow(row, view) {
  const [name, select, button] = row.children;
  const signature = JSON.stringify(view);
  if (rowViews.get(row) === signature && select.value === view.value) return;
  rowViews.set(row, signature);
  row.classList.toggle("nested", view.nested);
  name.textContent = view.name;
  select.setAttribute("aria-label", view.selectLabel);
  select.replaceChildren(...view.choices.map(([value, label]) => new Option(label, value)));
  select.value = view.value;
  button.textContent = view.buttonText;
  button.setAttribute("aria-label", view.buttonLabel);
}

// Rows are kept and updated in place. Building the list anew would drop the
// keyboard focus to the top of the page after every change.
function renderList(root, hostnames, viewOf) {
  const wanted = new Set(hostnames);
  const { activeElement } = document;
  const focusedAt = [...root.children].findIndex((row) => row.contains(activeElement));
  const rows = new Map();
  for (const row of [...root.children]) {
    if (wanted.has(row.dataset.hostname)) rows.set(row.dataset.hostname, row);
    else row.remove();
  }
  let next = root.firstElementChild;
  for (const hostname of hostnames) {
    const row = rows.get(hostname) || createRow(hostname);
    fillRow(row, viewOf(hostname));
    if (row === next) next = next.nextElementSibling;
    else root.insertBefore(row, next);
  }
  // The row in use is gone: go on with the one that took its place.
  if (focusedAt >= 0 && !activeElement.isConnected) {
    const row = root.children[Math.min(focusedAt, hostnames.length - 1)];
    if (row) row.querySelector(activeElement.localName).focus();
    else $("#hostname-input").focus({ preventScroll: true });
  }
}

// Shows the hostnames that match the list's search box.
function renderSearchable(name, hostnames, viewOf, emptyText) {
  const search = $(name === "rules" ? "#search" : "#learned-search");
  const needle = search.value.trim().toLowerCase().normalize("NFC");
  const visible = VKeyRules.sortBySite(hostnames).filter((hostname) =>
    hostname.includes(needle) || siteName(hostname).toLowerCase().includes(needle));
  search.hidden = hostnames.length < SEARCH_THRESHOLD && !needle;
  $(`#${name}-count`).textContent = hostnames.length || "";
  renderList($(`#${name}`), visible, viewOf);
  setText($(`#${name}-empty`), visible.length ? "" : hostnames.length ? t("noMatches") : emptyText);
}

function hasParentRule(hostname) {
  return rules.some((rule) => hostname.endsWith(`.${rule.hostname}`));
}

function renderRules() {
  renderSearchable("rules", rules.map((rule) => rule.hostname), (hostname) => {
    const { route } = rules.find((rule) => rule.hostname === hostname);
    const choices = [["english", t("optionEnglish")], ["tsf", t("optionTsf")]];
    // "Remember V/E" only means something under a parent domain's hard rule.
    if (route === "default" || VKeyRules.hasHardParent(hostname, rules)) {
      choices.push(["default", t("optionException")]);
    }
    const name = siteName(hostname);
    return {
      name,
      nested: hasParentRule(hostname),
      choices,
      value: route,
      selectLabel: t("routeFor", name),
      buttonText: t("remove"),
      buttonLabel: t("removeFor", name)
    };
  }, t("noRules"));
  $("#internal-tip").hidden = rules.some((rule) => rule.hostname === INTERNAL_HOSTNAME);
}

function renderLearned() {
  const hostnames = Object.keys(modes);
  renderSearchable("learned", hostnames, (hostname) => {
    const name = siteName(hostname);
    return {
      name,
      nested: false,
      choices: [["vietnamese", t("modeVietnamese")], ["english", t("modeEnglish")]],
      value: modes[hostname],
      selectLabel: t("modeFor", name),
      buttonText: t("forget"),
      buttonLabel: t("forgetFor", name)
    };
  }, t("noLearned"));
  $("#forget-all").hidden = !hostnames.length;
}

function render() {
  applyLanguage();
  document.title = t("optionsTitle");
  renderConnection();
  renderUpdate();
  $("#enabled").checked = settings.enabled;
  $("#persist-modes").checked = settings.persistModes;
  $("#default-mode").value = settings.defaultMode;
  $("#sync-rules").checked = settings.syncRules;
  $("#language").value = language;
  setText($("#sync-error"), settings.syncError ? t("syncError", settings.syncError) : "");
  setText($("#shortcut"), t("shortcutTitle", shortcut || t("shortcutUnset")));
  renderRules();
  renderLearned();
}

async function run(task) {
  try {
    await task();
  } catch (error) {
    say(t("actionFailed", errorText(error)));
    // Show what is stored, not what the failed action was meant to store.
    await loadState().catch(() => {});
  }
  render();
}

function bindSetting(selector, key, read, message = () => "") {
  $(selector).addEventListener("change", (event) => run(async () => {
    const value = read(event.target);
    await api.storage.local.set({ [key]: value });
    settings[key] = value;
    if (message(value)) say(message(value));
  }));
}

// One listener per list: calls act(hostname, control) for a control in a row.
function onRow(selector, type, control, act) {
  $(selector).addEventListener(type, (event) => {
    const target = event.target.closest(control);
    if (target) run(() => act(target.closest("li").dataset.hostname, target));
  });
}

onRow("#rules", "change", "select", async (hostname, select) => {
  const revert = await setRule(hostname, select.value);
  say(t("updated", siteName(hostname)), revert);
});

onRow("#rules", "click", "button", async (hostname) => {
  const revert = await changeRules((current) =>
    current.filter((item) => item.hostname !== hostname));
  say(t("removed", siteName(hostname)), revert);
});

onRow("#learned", "change", "select", async (hostname, select) => {
  await askBackground({ type: "set-mode", hostname, mode: select.value });
  await loadState();
  say(t("updated", siteName(hostname)));
});

onRow("#learned", "click", "button", async (hostname) => {
  say(t("forgotten", siteName(hostname)), await forget({ type: "forget-mode", hostname }));
});

$("#forget-all").addEventListener("click", () => run(async () => {
  say(t("forgotAll"), await forget({ type: "forget-all-modes" }));
  $("#undo").focus(); // The button that had the focus is gone now.
}));

async function addRule(hostname, route) {
  const revert = await setRule(hostname, route);
  // The new row must not be hidden by an earlier search.
  $("#search").value = "";
  say(t("saved", siteName(hostname)), revert);
}

function showAddError(text) {
  setText($("#add-error"), text);
  $("#hostname-input").setAttribute("aria-invalid", String(Boolean(text)));
}

$("#add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    const hostname = VKeyRules.parseHostnameInput($("#hostname-input").value);
    showAddError(hostname ? "" : t("invalidHostname"));
    if (!hostname) {
      $("#hostname-input").focus();
      return;
    }
    await addRule(hostname, $("#route-input").value);
    event.target.reset();
  });
});

$("#hostname-input").addEventListener("input", () => showAddError(""));

$("#internal-add").addEventListener("click", () => run(async () => {
  await addRule(INTERNAL_HOSTNAME, "english");
  render();
  $(`#rules li[data-hostname="${INTERNAL_HOSTNAME}"] select`).focus();
}));

$("#search").addEventListener("input", renderRules);
$("#learned-search").addEventListener("input", renderLearned);

$("#undo").addEventListener("click", () => run(async () => {
  const revert = undo;
  if (!revert) return;
  undo = null;
  try {
    await revert();
  } catch (error) {
    // Still on offer: nothing is lost until it has worked.
    say(t("actionFailed", errorText(error)), revert);
    return;
  }
  // First the rows, so the focus can go back to one that has just returned.
  render();
  say(t("undone"));
}));

$("#dismiss").addEventListener("click", () => say(""));

$("main").addEventListener("focusin", (event) => {
  lastFocus = event.target;
});

// Undo is at the end of the page, a long way from the list for the keyboard.
document.addEventListener("keydown", (event) => {
  // Autofill sends keydown events without a key.
  if (!undo || String(event.key).toLowerCase() !== "z"
      || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) {
    return;
  }
  // A text field with something in it has an undo of its own.
  if (event.target.matches("input[type=text], input[type=search]") && event.target.value) return;
  event.preventDefault();
  $("#undo").click();
});

bindSetting("#default-mode", "defaultMode", (select) => VKeyRules.normalizeMode(select.value));
bindSetting("#persist-modes", "persistModes", (input) => input.checked);
bindSetting("#sync-rules", "syncRules", (input) => input.checked);
bindSetting("#enabled", "enabled", (input) => input.checked,
  (on) => (on ? t("enabledStatus") : t("paused")));

$("#language").addEventListener("change", (event) => run(async () => {
  const next = VKeyI18n.normalizeLanguage(event.target.value);
  await api.storage.local.set({ language: next });
  language = next;
}));

$("#export").addEventListener("click", () => run(async () => {
  await loadState();
  const payload = JSON.stringify({ app: "vkey-browser", version: 1, rules }, null, 2);
  const url = URL.createObjectURL(new Blob([`${payload}\n`], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "vkey-browser-rules.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say(t("exported", rules.length));
}));

$("#import").addEventListener("click", () => $("#import-file").click());

$("#import-file").addEventListener("change", (event) => run(async () => {
  const [file] = event.target.files;
  if (!file) return;
  let imported = null;
  if (file.size <= MAX_IMPORT_BYTES) {
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed) ? parsed : parsed && parsed.rules;
      if (Array.isArray(list)) imported = list;
    } catch (_) {
      imported = null;
    }
  }
  // Lets the same file be chosen again.
  event.target.value = "";
  const usable = imported ? VKeyRules.normalizeRules(imported).length : 0;
  if (!imported || (imported.length > 0 && usable === 0)) {
    say(t("importInvalid"));
    return;
  }
  // Merge instead of replace: imported entries win on the same hostname and
  // everything else already configured stays.
  const revert = await changeRules((current) => current.concat(imported));
  say(t("imported", usable), revert);
}));

// Chromium has a page for this that only the browser's own tabs can open;
// Firefox has a function, from version 137.
const { openShortcutSettings } = api.commands || {};
const isFirefox = /firefox\//i.test(navigator.userAgent);
$("#shortcut-change").hidden = isFirefox && !openShortcutSettings;
$("#shortcut-change").addEventListener("click", () => run(() => (openShortcutSettings
  ? api.commands.openShortcutSettings()
  : api.tabs.create({ url: "chrome://extensions/shortcuts" }))));

async function loadShortcut() {
  try {
    const command = (await api.commands.getAll()).find((item) => item.name === "cycle-route");
    shortcut = (command && command.shortcut) || "";
  } catch (_) {
    shortcut = "";
  }
}

// Back from the shortcuts page, or from switching browser support on in VKey.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) loadShortcut().then(render).then(checkConnection);
});

api.storage.onChanged.addListener((_changes, area) => {
  if (area === "local" || area === "session") loadState().then(render, () => {});
});

async function init() {
  await Promise.all([loadState(), loadShortcut()]);
  render();
  await checkConnection();
}

run(init);
