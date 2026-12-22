// SPDX-License-Identifier: GPL-3.0-only
const api = globalThis.browser || globalThis.chrome;
const MODES_KEY = "domainModes";
const PRIVATE_MODES_KEY = "privateModes";
const $ = (selector) => document.querySelector(selector);

let hostname = "";
let incognito = false;
let language = VKeyI18n.DEFAULT_LANGUAGE;
let enabled = true;
let rules = VKeyRules.normalizeRules([]);
let defaultMode = "default";
let modes = VKeyRules.normalizeDomainModes({});
let selectedScope = "";
// The scope the user picked, or "" to follow the rule that governs the page.
let pickedScope = "";
let statusMessage = "";
let nativeStatus = { status: "connecting", error: "" };
let latestVersion = "";

function t(key, ...substitutions) {
  return VKeyI18n.t(language, key, substitutions);
}

async function loadState() {
  const local = await api.storage.local.get({
    enabled: true,
    rules: [],
    persistModes: false,
    defaultMode: "default",
    language: VKeyI18n.DEFAULT_LANGUAGE,
    latestVersion: "",
    [MODES_KEY]: {}
  });
  const session = await api.storage.session.get({ [MODES_KEY]: {}, [PRIVATE_MODES_KEY]: {} });
  const learned = (local.persistModes === true ? local : session)[MODES_KEY];
  enabled = local.enabled !== false;
  rules = VKeyRules.normalizeRules(local.rules);
  modes = VKeyRules.normalizeDomainModes(
    incognito ? { ...learned, ...session[PRIVATE_MODES_KEY] } : learned
  );
  defaultMode = VKeyRules.normalizeMode(local.defaultMode);
  language = VKeyI18n.normalizeLanguage(local.language);
  latestVersion = local.latestVersion;
}

function renderTitle() {
  const title = $("#hostname");
  title.replaceChildren();
  if (!hostname) {
    title.textContent = t("internalPage");
  } else {
    // Let a long hostname wrap after a dot instead of in the middle of a label.
    hostname.split(".").forEach((label, index) => {
      if (index) title.append(".", document.createElement("wbr"));
      title.append(label);
    });
  }
  title.classList.toggle("long", hostname.length > 20);
}

function renderScope() {
  const candidates = VKeyRules.scopeCandidates(hostname);
  const preferred = VKeyRules.defaultScope(hostname, rules);
  if (preferred && !candidates.includes(preferred)) candidates.push(preferred);
  selectedScope = candidates.includes(pickedScope) ? pickedScope : preferred;
  const select = $("#scope");
  select.replaceChildren(...candidates.map((candidate) => {
    const option = document.createElement("option");
    option.value = candidate;
    option.textContent = candidate;
    return option;
  }));
  select.value = selectedScope;
  select.disabled = !enabled;
  $("#scope-row").hidden = candidates.length < 2;
}

function renderConnection() {
  const element = $("#connection");
  const known = ["connected", "connecting", "rejected", "unavailable"];
  const state = known.includes(nativeStatus.status) ? nativeStatus.status : "error";
  element.dataset.state = state === "connected" || state === "connecting" ? state : "error";
  element.title = state === "connected" || state === "connecting" ? "" : nativeStatus.error || "";
  if (state === "connected") element.textContent = t("connected");
  else if (state === "connecting") element.textContent = t("connecting");
  else if (state === "rejected") element.textContent = t("rejected", nativeStatus.error);
  else if (state === "unavailable") element.textContent = t("statusUnavailable");
  else element.textContent = t("disconnected");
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
  renderTitle();
  $("#enabled").checked = enabled;

  // Show the rule that actually governs this page, including one inherited
  // from a parent domain, not just a rule stored under this exact hostname.
  const rule = hostname ? VKeyRules.matchRule(hostname, rules) : null;
  const route = rule ? rule.route : "default";
  renderScope();
  // The choices describe the selected scope. Showing the page's own route
  // there would leave it already checked, and picking it would do nothing.
  const scopeRoute = VKeyRules.routeForHostname(selectedScope, rules);
  for (const input of document.querySelectorAll('input[name="route"]')) {
    input.checked = input.value === scopeRoute;
  }
  $("#routes").disabled = !enabled || !hostname;

  let inherited = "";
  if (rule && rule.route === "default") inherited = t("exceptionAt", rule.hostname);
  else if (rule && (rule.hostname !== hostname || rule.hostname !== selectedScope)) {
    inherited = t("inheritedFrom", rule.hostname);
  }
  $("#inherited").textContent = inherited;

  const remembered = hostname ? VKeyRules.modeForHostname(hostname, modes) : "default";
  let rememberedText = "";
  if (!hostname) rememberedText = "";
  else if (route === "english") rememberedText = t("hardEnglishWins");
  else if (remembered !== "default") rememberedText = ""; // The V/E choice shows it.
  else if (defaultMode === "vietnamese") rememberedText = t("rememberedDefault", t("modeVietnamese"));
  else if (defaultMode === "english") rememberedText = t("rememberedDefault", t("modeEnglish"));
  else rememberedText = t("rememberedNone");
  for (const input of document.querySelectorAll('input[name="mode"]')) {
    input.checked = input.value === remembered;
  }
  $("#modes").hidden = !hostname || route === "english";
  $("#modes").disabled = !enabled;
  $("#remembered").textContent = rememberedText;
  $("#forget").hidden = remembered === "default";

  $("#status").textContent = statusMessage || (enabled ? "" : t("paused"));
  renderConnection();
  renderUpdate();
}

async function updateNativeStatus() {
  try {
    const state = await api.runtime.sendMessage({ type: "get-native-status" });
    nativeStatus = state && state.status ? state : { status: "error", error: "" };
  } catch (error) {
    nativeStatus = {
      status: "unavailable",
      error: error && error.message ? error.message : String(error)
    };
  }
  renderConnection();
}

async function run(task) {
  try {
    await task();
  } catch (error) {
    statusMessage = t("actionFailed", error && error.message ? error.message : String(error));
  }
  render();
}

$("#enabled").addEventListener("change", (event) => run(async () => {
  enabled = event.target.checked;
  await api.storage.local.set({ enabled });
  statusMessage = enabled ? t("enabledStatus") : "";
}));

$("#scope").addEventListener("change", (event) => {
  pickedScope = event.target.value;
  statusMessage = "";
  render();
});

$("#routes").addEventListener("change", (event) => run(async () => {
  const route = event.target.value;
  pickedScope = selectedScope;
  // Start from what is stored now, not what this popup loaded when it opened.
  const stored = await api.storage.local.get({ rules: [] });
  rules = VKeyRules.applyRoute(stored.rules, hostname, selectedScope, route);
  await api.storage.local.set({ rules });
  const effective = VKeyRules.matchRule(hostname, rules);
  if (route !== "default") statusMessage = t("ruleSaved", selectedScope);
  else if (effective && effective.route === "default") {
    statusMessage = t("exceptionSaved", effective.hostname);
  } else statusMessage = t("ruleRemoved");
}));

async function askBackground(message) {
  const response = await api.runtime.sendMessage(message);
  if (!response || response.ok !== true) throw new Error(response && response.error || "no response");
  await loadState();
}

$("#modes").addEventListener("change", (event) => run(async () => {
  await askBackground({ type: "set-mode", hostname, mode: event.target.value, incognito });
  statusMessage = "";
}));

$("#forget").addEventListener("click", () => run(async () => {
  await askBackground({ type: "forget-mode", hostname });
  statusMessage = t("forgotSite");
}));

$("#options").addEventListener("click", () => api.runtime.openOptionsPage());

api.storage.onChanged.addListener(() => {
  loadState().then(render, () => {});
});

async function init() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const candidate = VKeyRules.hostnameFromUrl(tab && tab.url);
  hostname = VKeyRules.isValidHostname(candidate) ? candidate : "";
  incognito = Boolean(tab && tab.incognito);
  await loadState();
  render();
  await updateNativeStatus();
  // The background retries the native host when the popup opens; look again
  // once that attempt has had time to succeed or fail.
  setTimeout(updateNativeStatus, 500);
  setTimeout(updateNativeStatus, 1500);
}

run(init);
