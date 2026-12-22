// SPDX-License-Identifier: GPL-3.0-only
(function (root) {
  "use strict";

  const ROUTES = Object.freeze(["default", "english", "tsf"]);
  const MODES = Object.freeze(["default", "vietnamese", "english"]);
  const NATIVE_PROTOCOL = 2;
  // Mirrors IsSafeHostname in VKeyBrowserHost: anything else is rejected there.
  const HOSTNAME_PATTERN = /^[a-z0-9.-]+$/;
  const MAX_HOSTNAME_LENGTH = 253;
  // Second-level labels that act as public suffixes under country TLDs
  // (com.vn, co.uk, ...). A heuristic, not the Public Suffix List: it only
  // decides which parent domains the popup offers as a rule scope.
  const SECOND_LEVEL_LABELS = new Set([
    "ac", "biz", "co", "com", "edu", "go", "gob", "gov", "health", "info",
    "int", "mil", "name", "ne", "net", "nom", "or", "org", "pro"
  ]);
  // Open to anyone under .vn, but ordinary names under other country TLDs.
  const VN_SECOND_LEVEL_LABELS = new Set(["ai", "id", "io"]);
  // Values produced by the normalizers below are remembered so hot paths
  // (one lookup per heartbeat) do not normalize them again.
  const normalizedRuleLists = new WeakSet();
  const normalizedModeMaps = new WeakSet();

  function normalizeHostname(value) {
    return String(value || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  }

  function isValidHostname(value) {
    return typeof value === "string"
      && value.length > 0
      && value.length <= MAX_HOSTNAME_LENGTH
      && HOSTNAME_PATTERN.test(value);
  }

  function covers(parent, hostname) {
    return hostname === parent || hostname.endsWith(`.${parent}`);
  }

  function nearestParentRule(hostname, list) {
    let best = null;
    for (const rule of list) {
      if (rule.hostname !== hostname && covers(rule.hostname, hostname)
          && (!best || rule.hostname.length > best.hostname.length)) {
        best = rule;
      }
    }
    return best;
  }

  // A "default" rule is an exception: it exempts a subdomain from a hard rule
  // on a parent domain. Without such a parent it has no effect and is dropped.
  function hasHardParent(hostname, rules) {
    const parent = nearestParentRule(normalizeHostname(hostname), rulesOf(rules));
    return Boolean(parent && parent.route !== "default");
  }

  function normalizeRules(value) {
    if (normalizedRuleLists.has(value)) return value;
    const unique = new Map();
    if (Array.isArray(value)) {
      for (const item of value) {
        const hostname = normalizeHostname(item && item.hostname);
        if (isValidHostname(hostname) && item && ROUTES.includes(item.route)) {
          unique.set(hostname, Object.freeze({ hostname, route: item.route }));
        }
      }
    }
    const all = [...unique.values()];
    const kept = all.filter((rule) => {
      if (rule.route !== "default") return true;
      const parent = nearestParentRule(rule.hostname, all);
      return Boolean(parent && parent.route !== "default");
    });
    kept.sort((a, b) => a.hostname.localeCompare(b.hostname));
    Object.freeze(kept);
    normalizedRuleLists.add(kept);
    return kept;
  }

  function rulesOf(value) {
    return normalizedRuleLists.has(value) ? value : normalizeRules(value);
  }

  function normalizeDomainModes(value) {
    if (normalizedModeMaps.has(value)) return value;
    const normalized = {};
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [rawHostname, rawMode] of Object.entries(value)) {
        const hostname = normalizeHostname(rawHostname);
        const mode = typeof rawMode === "boolean"
          ? (rawMode ? "vietnamese" : "english")
          : String(rawMode || "").toLowerCase();
        if (isValidHostname(hostname) && MODES.includes(mode) && mode !== "default") {
          normalized[hostname] = mode;
        }
      }
    }
    Object.freeze(normalized);
    normalizedModeMaps.add(normalized);
    return normalized;
  }

  // The longest configured parent domain that covers the hostname, or null.
  function matchRule(hostname, rules) {
    const host = normalizeHostname(hostname);
    let best = null;
    for (const rule of rulesOf(rules)) {
      if (covers(rule.hostname, host)
          && (!best || rule.hostname.length > best.hostname.length)) {
        best = rule;
      }
    }
    return best;
  }

  function routeForHostname(hostname, rules) {
    const rule = matchRule(hostname, rules);
    return rule ? rule.route : "default";
  }

  function routeForContext(enabled, hostname, rules) {
    return enabled ? routeForHostname(hostname, rules) : "default";
  }

  function normalizeMode(value) {
    return MODES.includes(value) ? value : "default";
  }

  function modeForHostname(hostname, domainModes) {
    const host = normalizeHostname(hostname);
    const normalized = normalizeDomainModes(domainModes);
    return Object.prototype.hasOwnProperty.call(normalized, host)
      ? normalized[host]
      : "default";
  }

  // defaultMode: what to ask for on a website with nothing remembered.
  function contextForHostname(enabled, hostname, rules, domainModes, defaultMode = "default") {
    if (!enabled) return { route: "default", mode: "default" };
    const route = routeForHostname(hostname, rules);
    // A configured English rule is a hard lock. Do not let a remembered
    // session mode compete with it; the native side also blocks the hotkey.
    if (route === "english") return { route, mode: "default" };
    const mode = modeForHostname(hostname, domainModes);
    return { route, mode: mode === "default" ? normalizeMode(defaultMode) : mode };
  }

  // What the toolbar badge should say about a hostname:
  // off | none | hard-english | tsf | vietnamese | english
  function statusForContext(enabled, hostname, rules, domainModes) {
    if (!enabled) return "off";
    const host = normalizeHostname(hostname);
    if (!isValidHostname(host)) return "none";
    const { route, mode } = contextForHostname(true, host, rules, domainModes);
    if (route === "english") return "hard-english";
    if (route === "tsf") return "tsf";
    return mode === "default" ? "none" : mode;
  }

  function registrableDomain(hostname) {
    const host = normalizeHostname(hostname);
    if (!host.includes(".") || /^\d+(\.\d+){3}$/.test(host)) return host;
    const labels = host.split(".");
    const tld = labels[labels.length - 1];
    const second = labels[labels.length - 2];
    const suffixLabels = labels.length >= 3 && tld.length === 2
      && (SECOND_LEVEL_LABELS.has(second)
        || (tld === "vn" && VN_SECOND_LEVEL_LABELS.has(second))) ? 2 : 1;
    return labels.slice(-(suffixLabels + 1)).join(".");
  }

  // The hostname followed by each parent domain a rule could be attached to,
  // most specific first, stopping at the registrable domain.
  function scopeCandidates(hostname) {
    const host = normalizeHostname(hostname);
    if (!isValidHostname(host)) return [];
    const base = registrableDomain(host);
    const candidates = [host];
    let current = host;
    while (current !== base && current.includes(".")) {
      current = current.slice(current.indexOf(".") + 1);
      if (!covers(base, current)) break;
      candidates.push(current);
    }
    return candidates;
  }

  // Where a new rule for this hostname should go by default: next to the rule
  // that already governs it, otherwise the whole site for a bare "www." host.
  function defaultScope(hostname, rules) {
    const host = normalizeHostname(hostname);
    if (!isValidHostname(host)) return "";
    const rule = matchRule(host, rules);
    if (rule) return rule.hostname;
    if (host.startsWith("www.") && registrableDomain(host) !== host) return host.slice(4);
    return host;
  }

  // Makes `route` the effective route of `hostname` by writing a rule at
  // `scope` (the hostname itself or one of its parents). More specific rules
  // between the scope and the hostname would shadow the new one, so they go.
  function applyRoute(rules, hostname, scope, route) {
    const current = rulesOf(rules);
    const host = normalizeHostname(hostname);
    const target = normalizeHostname(scope) || host;
    if (!isValidHostname(host) || !isValidHostname(target) || !covers(target, host)
        || !ROUTES.includes(route)) {
      return current;
    }
    const next = current.filter((rule) =>
      !(covers(rule.hostname, host) && covers(target, rule.hostname)));
    next.push({ hostname: target, route });
    return normalizeRules(next);
  }

  function nextRoute(route) {
    return ROUTES[(ROUTES.indexOf(route) + 1) % ROUTES.length];
  }

  function modeFromNativeMessage(message) {
    if (!message || typeof message !== "object") return null;
    if (message.protocol !== undefined && message.protocol !== NATIVE_PROTOCOL) return null;
    const event = message.event || message.type;
    if (event !== "mode-changed" && event !== "hotkey") return null;
    if (typeof message.vietnamese === "boolean") {
      return message.vietnamese ? "vietnamese" : "english";
    }
    const mode = String(message.mode || "").toLowerCase();
    return mode === "vietnamese" || mode === "english" ? mode : null;
  }

  function hostnameFromUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:"
        ? normalizeHostname(url.hostname)
        : "";
    } catch (_) {
      return "";
    }
  }

  // Accepts what people actually paste into the options page: a bare domain,
  // a full URL, "*.example.com", or a name with diacritics (stored as
  // punycode, which is what the browser reports for the tab).
  function parseHostnameInput(value) {
    const text = String(value || "").trim().replace(/^\*\./, "");
    if (!text) return "";
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
    const hostname = hostnameFromUrl(candidate);
    return isValidHostname(hostname) ? hostname : "";
  }

  // A release tag such as "v0.3.0" as the dotted number a manifest carries,
  // or "" when the tag is something else.
  function versionFromTag(tag) {
    const text = String(tag || "").trim().replace(/^v/i, "");
    return /^\d{1,9}(\.\d{1,9}){0,3}$/.test(text) ? text : "";
  }

  function isNewerVersion(candidate, current) {
    const next = versionFromTag(candidate);
    const base = versionFromTag(current);
    if (!next || !base) return false;
    const a = next.split(".").map(Number);
    const b = base.split(".").map(Number);
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const difference = (a[index] || 0) - (b[index] || 0);
      if (difference) return difference > 0;
    }
    return false;
  }

  const api = {
    ROUTES,
    MODES,
    NATIVE_PROTOCOL,
    normalizeHostname,
    isValidHostname,
    normalizeRules,
    normalizeDomainModes,
    normalizeMode,
    hasHardParent,
    matchRule,
    routeForHostname,
    routeForContext,
    modeForHostname,
    contextForHostname,
    statusForContext,
    registrableDomain,
    scopeCandidates,
    defaultScope,
    applyRoute,
    nextRoute,
    modeFromNativeMessage,
    hostnameFromUrl,
    parseHostnameInput,
    versionFromTag,
    isNewerVersion
  };
  root.VKeyRules = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
