// SPDX-License-Identifier: GPL-3.0-only
// What the popup and the options page have in common. Both load this file
// before their own script, which uses these names directly.
const api = globalThis.browser || globalThis.chrome;
const MODES_KEY = "domainModes";
const PRIVATE_MODES_KEY = "privateModes";
const NATIVE_STATE_KEY = "nativeState";
const $ = (selector) => document.querySelector(selector);

let language = VKeyI18n.DEFAULT_LANGUAGE;
let appliedLanguage = "";
// status: what the background stores (connecting, connected, rejected, error),
// or "unavailable" when the background itself does not answer.
let nativeState = { status: "connecting", error: "" };
let latestVersion = "";

function t(key, ...substitutions) {
  return VKeyI18n.t(language, key, substitutions);
}

function siteName(hostname) {
  return VKeyI18n.siteName(language, hostname);
}

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

// Writing to a live region makes screen readers read it out again, even when
// the text is the same.
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function applyLanguage() {
  if (appliedLanguage === language) return;
  appliedLanguage = language;
  VKeyI18n.apply(document, language);
}

// The background owns the remembered modes; ask it instead of writing them here.
async function askBackground(message) {
  const response = await api.runtime.sendMessage(message);
  if (!response || response.ok !== true) throw new Error(response && response.error || "no response");
  return response;
}

// Asking also makes the background retry a missing host at once. Whatever
// comes of that arrives as a change in storage.session.
async function checkConnection() {
  try {
    const state = await api.runtime.sendMessage({ type: "get-native-status" });
    nativeState = state && state.status ? state : { status: "unavailable", error: "" };
  } catch (error) {
    nativeState = { status: "unavailable", error: errorText(error) };
  }
  renderConnection();
}

function isWorking() {
  return nativeState.status === "connected" || nativeState.status === "connecting";
}

function connectionLabel(status) {
  if (status === "connected") return t("connected");
  if (status === "connecting") return t("connecting");
  if (status === "rejected") return t("rejected");
  if (status === "unavailable") return t("statusUnavailable");
  return t("disconnected");
}

// What the user can do about it. The error texts are Chromium's and Firefox's.
function connectionHelp({ status, error }) {
  if (status === "unavailable") return t("helpReload");
  if (status === "rejected") {
    return error === "browser_allowlist" ? t("helpBrowser") : t("helpUpdate");
  }
  if (/not found|no such native application/i.test(error)) return t("helpSetup");
  if (/forbidden/i.test(error)) return t("helpForbidden");
  return t("helpRestart");
}

function renderConnection() {
  const { status, error } = nativeState;
  const working = isWorking();
  const element = $("#connection");
  element.dataset.state = working ? status : "error";
  setText(element, connectionLabel(status));
  $("#help").hidden = working;
  setText($("#help-text"), working ? "" : connectionHelp(nativeState));
  setText($("#help-detail"), working || !error ? "" : t("helpDetail", error));
}

// The background stores the latest release tag; show it only while it is
// newer than the version that is running.
function renderUpdate() {
  const newer = VKeyRules.isNewerVersion(latestVersion, api.runtime.getManifest().version);
  $("#update").hidden = !newer;
  setText($("#update"), newer ? t("updateAvailable", latestVersion) : "");
}
