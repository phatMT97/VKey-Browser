// SPDX-License-Identifier: GPL-3.0-only
const api = globalThis.browser || globalThis.chrome;
const MAX_IMPORT_BYTES = 1024 * 1024;
const MODES_KEY = "domainModes";
const SEARCH_THRESHOLD = 6;
const $ = (selector) => document.querySelector(selector);

let rules = VKeyRules.normalizeRules([]);
let language = VKeyI18n.DEFAULT_LANGUAGE;
let settings = {
  enabled: true, persistModes: false, defaultMode: "default", syncRules: false, syncError: ""
};
let modes = VKeyRules.normalizeDomainModes({});
let filter = "";
let learnedFilter = "";
let statusMessage = "";
let shortcut = "";
let latestVersion = "";

function t(key, ...substitutions) {
  return VKeyI18n.t(language, key, substitutions);
}

async function loadState() {
  const stored = await api.storage.local.get({
    enabled: true,
    rules: [],
    persistModes: false,
    defaultMode: "default",
    syncRules: false,
    syncError: "",
    language: VKeyI18n.DEFAULT_LANGUAGE,
    latestVersion: "",
    [MODES_KEY]: {}
  });
  const learned = stored.persistModes === true
    ? stored
    : await api.storage.session.get({ [MODES_KEY]: {} });
  modes = VKeyRules.normalizeDomainModes(learned[MODES_KEY]);
  rules = VKeyRules.normalizeRules(stored.rules);
  language = VKeyI18n.normalizeLanguage(stored.language);
  latestVersion = stored.latestVersion;
  settings = {
    enabled: stored.enabled !== false,
    persistModes: stored.persistModes === true,
    defaultMode: VKeyRules.normalizeMode(stored.defaultMode),
    syncRules: stored.syncRules === true,
    syncError: typeof stored.syncError === "string" ? stored.syncError : ""
  };
}

// Rules are always changed from what is stored right now. The popup, the
// keyboard shortcut and sync can all write while this page stays open.
async function changeRules(change) {
  const stored = await api.storage.local.get({ rules: [] });
  rules = VKeyRules.normalizeRules(change(VKeyRules.normalizeRules(stored.rules)));
  await api.storage.local.set({ rules });
}

function routeSelect(rule) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", t("routeFor", rule.hostname));
  const choices = [["english", "optionEnglish"], ["tsf", "optionTsf"]];
  // "Remember V/E" only means something under a parent domain's hard rule.
  if (rule.route === "default" || VKeyRules.hasHardParent(rule.hostname, rules)) {
    choices.push(["default", "optionException"]);
  }
  for (const [value, label] of choices) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = t(label);
    option.selected = rule.route === value;
    select.append(option);
  }
  select.addEventListener("change", () => run(async () => {
    const route = select.value;
    await changeRules((current) => current.map((item) =>
      item.hostname === rule.hostname ? { hostname: item.hostname, route } : item));
    statusMessage = t("updated", rule.hostname);
  }));
  return select;
}

function renderRules() {
  const root = $("#rules");
  const needle = filter.trim().toLowerCase();
  const visible = needle ? rules.filter((rule) => rule.hostname.includes(needle)) : rules;
  $("#search").hidden = rules.length < SEARCH_THRESHOLD && !needle;
  root.replaceChildren();
  for (const rule of visible) {
    const row = document.createElement("div");
    row.className = "rule";
    const text = document.createElement("span");
    text.textContent = rule.hostname;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = t("remove");
    remove.setAttribute("aria-label", t("removeFor", rule.hostname));
    remove.addEventListener("click", () => run(async () => {
      await changeRules((current) => current.filter((item) => item.hostname !== rule.hostname));
      statusMessage = t("removed", rule.hostname);
    }));
    row.append(text, routeSelect(rule), remove);
    root.append(row);
  }
  if (!visible.length) root.textContent = t(rules.length ? "noMatches" : "noRules");
}

// The background owns the remembered modes; ask it instead of writing them here.
async function askBackground(message) {
  const response = await api.runtime.sendMessage(message);
  if (!response || response.ok !== true) throw new Error(response && response.error || "no response");
  await loadState();
}

function learnedRow(hostname) {
  const row = document.createElement("div");
  row.className = "rule";
  const text = document.createElement("span");
  text.textContent = hostname;
  const select = document.createElement("select");
  select.setAttribute("aria-label", t("modeFor", hostname));
  for (const [value, label] of [["vietnamese", t("modeVietnamese")], ["english", t("modeEnglish")]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = modes[hostname] === value;
    select.append(option);
  }
  select.addEventListener("change", () => run(async () => {
    await askBackground({ type: "set-mode", hostname, mode: select.value });
    statusMessage = t("updated", hostname);
  }));
  const forget = document.createElement("button");
  forget.type = "button";
  forget.textContent = t("forget");
  forget.setAttribute("aria-label", t("forgetFor", hostname));
  forget.addEventListener("click", () => run(async () => {
    await askBackground({ type: "forget-mode", hostname });
    statusMessage = t("forgotten", hostname);
  }));
  row.append(text, select, forget);
  return row;
}

function renderLearned() {
  const root = $("#learned");
  const hostnames = Object.keys(modes).sort();
  const needle = learnedFilter.trim().toLowerCase();
  const visible = hostnames.filter((hostname) => hostname.includes(needle));
  $("#learned-search").hidden = hostnames.length < SEARCH_THRESHOLD && !needle;
  $("#forget-all").hidden = !hostnames.length;
  root.replaceChildren(...visible.map(learnedRow));
  if (!visible.length) root.textContent = hostnames.length ? t("noMatches") : t("noLearned");
}

// The background stores the latest release tag; show it only while it is
// newer than the version that is running.
function renderUpdate() {
  const newer = VKeyRules.isNewerVersion(latestVersion, api.runtime.getManifest().version);
  $("#update").hidden = !newer;
  $("#update").textContent = newer ? t("updateAvailable", latestVersion) : "";
}

function render() {
  VKeyI18n.apply(document, language);
  document.title = t("optionsTitle");
  $("#enabled").checked = settings.enabled;
  $("#persist-modes").checked = settings.persistModes;
  $("#default-mode").value = settings.defaultMode;
  $("#sync-rules").checked = settings.syncRules;
  $("#language").value = language;
  $("#sync-error").hidden = !settings.syncError;
  $("#sync-error").textContent = settings.syncError ? t("syncError", settings.syncError) : "";
  $("#shortcut").textContent = t("shortcutHint", shortcut || t("shortcutUnset"));
  $("#status").textContent = statusMessage;
  renderUpdate();
  renderRules();
  renderLearned();
}

async function run(task) {
  try {
    await task();
  } catch (error) {
    statusMessage = t("actionFailed", error && error.message ? error.message : String(error));
  }
  render();
}

function bindSetting(selector, key) {
  $(selector).addEventListener("change", (event) => run(async () => {
    settings[key] = event.target.checked;
    await api.storage.local.set({ [key]: settings[key] });
    statusMessage = "";
  }));
}

$("#add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    const hostname = VKeyRules.parseHostnameInput($("#hostname-input").value);
    if (!hostname) {
      statusMessage = t("invalidHostname");
      return;
    }
    const route = $("#route-input").value;
    await changeRules((current) => current
      .filter((item) => item.hostname !== hostname)
      .concat({ hostname, route }));
    event.target.reset();
    statusMessage = t("saved", hostname);
  });
});

$("#search").addEventListener("input", (event) => {
  filter = event.target.value;
  renderRules();
});

$("#learned-search").addEventListener("input", (event) => {
  learnedFilter = event.target.value;
  renderLearned();
});

$("#default-mode").addEventListener("change", (event) => run(async () => {
  settings.defaultMode = VKeyRules.normalizeMode(event.target.value);
  await api.storage.local.set({ defaultMode: settings.defaultMode });
  statusMessage = "";
}));

bindSetting("#persist-modes", "persistModes");
bindSetting("#sync-rules", "syncRules");

$("#enabled").addEventListener("change", (event) => run(async () => {
  settings.enabled = event.target.checked;
  await api.storage.local.set({ enabled: settings.enabled });
  statusMessage = settings.enabled ? t("enabledStatus") : t("paused");
}));

$("#language").addEventListener("change", (event) => run(async () => {
  language = VKeyI18n.normalizeLanguage(event.target.value);
  await api.storage.local.set({ language });
  statusMessage = "";
}));

$("#forget-all").addEventListener("click", () => run(async () => {
  await askBackground({ type: "forget-all-modes" });
  statusMessage = t("forgotAll");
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
  statusMessage = t("exported", rules.length);
}));

$("#import").addEventListener("click", () => $("#import-file").click());

$("#import-file").addEventListener("change", (event) => run(async () => {
  const [file] = event.target.files;
  event.target.value = "";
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
  const usable = imported ? VKeyRules.normalizeRules(imported).length : 0;
  if (!imported || (imported.length > 0 && usable === 0)) {
    statusMessage = t("importInvalid");
    return;
  }
  // Merge instead of replace: imported entries win on the same hostname and
  // everything else already configured stays.
  await changeRules((current) => current.concat(imported));
  statusMessage = t("imported", usable);
}));

api.storage.onChanged.addListener((_changes, area) => {
  if (area === "local" || area === "session") loadState().then(render, () => {});
});

async function init() {
  await loadState();
  if (api.commands && api.commands.getAll) {
    try {
      const commands = await api.commands.getAll();
      const command = commands.find((item) => item.name === "cycle-route");
      shortcut = command && command.shortcut ? command.shortcut : "";
    } catch (_) {
      shortcut = "";
    }
  }
}

run(init);
