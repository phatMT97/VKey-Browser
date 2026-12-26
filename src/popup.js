// SPDX-License-Identifier: GPL-3.0-only
// "" when VKey cannot take a rule for the page; its `address` is shown then.
let hostname = "";
let address = "";
let incognito = false;
let enabled = true;
let rules = VKeyRules.normalizeRules([]);
let defaultMode = "default";
let modes = VKeyRules.normalizeDomainModes({});
let selectedScope = "";
// The scope the user picked, or "" to follow the rule that governs the page.
let pickedScope = "";
let statusMessage = "";

// Closing the popup gives the focus back to the page, and only the end of this
// connection tells the background about it.
api.runtime.connect({ name: "popup" });

async function loadState() {
  const [local, session] = await Promise.all([
    api.storage.local.get({
      enabled: true,
      rules: [],
      persistModes: false,
      defaultMode: "default",
      language: VKeyI18n.DEFAULT_LANGUAGE,
      latestVersion: "",
      [MODES_KEY]: {}
    }),
    api.storage.session.get({
      [MODES_KEY]: {}, [PRIVATE_MODES_KEY]: {}, [NATIVE_STATE_KEY]: nativeState
    })
  ]);
  const learned = (local.persistModes === true ? local : session)[MODES_KEY];
  enabled = local.enabled !== false;
  rules = VKeyRules.normalizeRules(local.rules);
  modes = VKeyRules.normalizeDomainModes(
    incognito ? { ...learned, ...session[PRIVATE_MODES_KEY] } : learned
  );
  defaultMode = VKeyRules.normalizeMode(local.defaultMode);
  language = VKeyI18n.normalizeLanguage(local.language);
  latestVersion = local.latestVersion;
  nativeState = session[NATIVE_STATE_KEY];
}

function renderTitle() {
  const title = $("#hostname");
  const name = hostname ? siteName(hostname) : address;
  title.replaceChildren();
  // Let a long hostname wrap after a dot instead of in the middle of a label.
  name.split(".").forEach((label, index) => {
    if (index) title.append(".", document.createElement("wbr"));
    title.append(label);
  });
  title.classList.toggle("long", name.length > 20);
}

function renderScope() {
  const candidates = VKeyRules.scopeCandidates(hostname);
  const preferred = VKeyRules.defaultScope(hostname, rules);
  if (preferred && !candidates.includes(preferred)) candidates.push(preferred);
  selectedScope = candidates.includes(pickedScope) ? pickedScope : preferred;
  const select = $("#scope");
  select.replaceChildren(...candidates.map((candidate) => new Option(siteName(candidate), candidate)));
  select.value = selectedScope;
  select.disabled = !enabled;
  $("#scope-row").hidden = candidates.length < 2;
}

function routeNote(rule) {
  const notes = [];
  if (rule && rule.route === "default") notes.push(t("exceptionAt", siteName(rule.hostname)));
  else if (rule && (rule.hostname !== hostname || rule.hostname !== selectedScope)) {
    notes.push(t("inheritedFrom", siteName(rule.hostname)));
  }
  if (rule && rule.route === "tsf") notes.push(t("tsfNote"));
  return notes.join(" ");
}

function rememberedNote(rule, remembered) {
  if (rule && rule.route === "english") return t("hardEnglishWins");
  // The V/E choice shows it, or VKey cannot do what the notes below suggest.
  if (remembered !== "default" || !isWorking()) return "";
  if (hostname === VKeyRules.INTERNAL_HOSTNAME && !rule) return t("rememberedInternal");
  if (defaultMode === "vietnamese") return t("rememberedDefault", t("modeVietnamese"));
  if (defaultMode === "english") return t("rememberedDefault", t("modeEnglish"));
  return t("rememberedNone");
}

function render() {
  applyLanguage();
  renderTitle();
  renderConnection();
  renderUpdate();
  $("#enabled").checked = enabled;
  $("#controls").hidden = !hostname;
  $("#unsupported").hidden = Boolean(hostname);
  renderScope();

  // The choices describe the selected scope. Showing the page's own route
  // there would leave it already checked, and picking it would do nothing.
  const scopeRoute = VKeyRules.routeForHostname(selectedScope, rules);
  for (const input of document.querySelectorAll('input[name="route"]')) {
    input.checked = input.value === scopeRoute;
  }
  $("#routes").disabled = !enabled;
  // The rule that actually governs this page can come from a parent domain.
  const rule = VKeyRules.matchRule(hostname, rules);
  setText($("#route-note"), routeNote(rule));

  const remembered = VKeyRules.modeForHostname(hostname, modes);
  for (const input of document.querySelectorAll('input[name="mode"]')) {
    input.checked = input.value === remembered;
  }
  $("#modes").hidden = Boolean(rule && rule.route === "english");
  $("#modes").disabled = !enabled;
  setText($("#modes-legend"), hostname === VKeyRules.INTERNAL_HOSTNAME
    ? t("modeLegendInternal")
    : t("modeLegend"));
  $("#forget").hidden = remembered === "default";
  $("#forget").setAttribute("aria-label", t("forgetFor", siteName(hostname)));
  setText($("#remembered"), rememberedNote(rule, remembered));

  setText($("#status"), statusMessage || (enabled ? "" : t("paused")));
}

async function run(task) {
  try {
    await task();
  } catch (error) {
    statusMessage = t("actionFailed", errorText(error));
    // Show what is stored, not what the failed action was meant to store.
    await loadState().catch(() => {});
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
  if (route !== "default") statusMessage = t("ruleSaved", siteName(selectedScope));
  else if (effective && effective.route === "default") {
    statusMessage = t("exceptionSaved", siteName(effective.hostname));
  } else statusMessage = t("ruleRemoved");
}));

$("#modes").addEventListener("change", (event) => run(async () => {
  await askBackground({ type: "set-mode", hostname, mode: event.target.value, incognito });
  await loadState();
  statusMessage = "";
}));

$("#forget").addEventListener("click", () => run(async () => {
  await askBackground({ type: "forget-mode", hostname });
  await loadState();
  statusMessage = t("forgotSite");
  // The button is about to disappear; stay next to it.
  $('input[name="mode"]').focus();
}));

$("#options").addEventListener("click", () => api.runtime.openOptionsPage());

api.storage.onChanged.addListener(() => {
  loadState().then(render, () => {});
});

async function init() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  address = VKeyRules.hostnameFromUrl(tab && tab.url);
  // To the user, a tab that has not reached its first page is a new tab.
  hostname = VKeyRules.siteForTab(tab) || (address ? "" : VKeyRules.INTERNAL_HOSTNAME);
  incognito = Boolean(tab && tab.incognito);
  await loadState();
  render();
  await checkConnection();
}

run(init);
