// SPDX-License-Identifier: GPL-3.0-only
const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../src/rules.js");

test("longest matching parent domain wins", () => {
  const configured = [
    { hostname: "example.com", route: "english" },
    { hostname: "forum.example.com", route: "tsf" }
  ];
  assert.equal(rules.routeForHostname("www.example.com", configured), "english");
  assert.equal(rules.routeForHostname("x.forum.example.com", configured), "tsf");
});

test("unrelated suffix does not match", () => {
  assert.equal(rules.routeForHostname("notexample.com", [
    { hostname: "example.com", route: "english" }
  ]), "default");
});

test("global pause resolves every hostname to default without deleting rules", () => {
  const configured = [{ hostname: "voz.vn", route: "english" }];
  assert.equal(rules.routeForContext(true, "voz.vn", configured), "english");
  assert.equal(rules.routeForContext(false, "voz.vn", configured), "default");
  assert.deepEqual(configured, [{ hostname: "voz.vn", route: "english" }]);
});

test("only http and https URLs expose a hostname", () => {
  assert.equal(rules.hostnameFromUrl("https://Sub.Example.com/path?q=secret"), "sub.example.com");
  assert.equal(rules.hostnameFromUrl("chrome://settings"), "");
});

test("session modes are normalized and scoped to an exact hostname", () => {
  const modes = rules.normalizeDomainModes({
    "WWW.Example.com.": true,
    "forum.example.com": "english",
    "bad host": "vietnamese",
    "ignored.example.com": "default"
  });
  assert.deepEqual(modes, {
    "www.example.com": "vietnamese",
    "forum.example.com": "english"
  });
  assert.equal(rules.modeForHostname("www.example.com", modes), "vietnamese");
  assert.equal(rules.modeForHostname("child.www.example.com", modes), "default");
  assert.equal(rules.modeForHostname("toString", {}), "default");
});

test("hard English wins over a remembered session mode", () => {
  assert.deepEqual(rules.contextForHostname(true, "chat.example.com", [
    { hostname: "example.com", route: "english" }
  ], {
    "chat.example.com": "vietnamese"
  }), { route: "english", mode: "default" });
});

test("TSF hard routing can retain the learned V/E mode", () => {
  assert.deepEqual(rules.contextForHostname(true, "editor.example.com", [
    { hostname: "editor.example.com", route: "tsf" }
  ], {
    "editor.example.com": "english"
  }), { route: "tsf", mode: "english" });
  assert.deepEqual(rules.contextForHostname(false, "editor.example.com", [], {
    "editor.example.com": "english"
  }), { route: "default", mode: "default" });
});

test("native hotkey events expose only a valid V/E result", () => {
  assert.equal(rules.modeFromNativeMessage({
    protocol: 2,
    event: "mode-changed",
    mode: "vietnamese"
  }), "vietnamese");
  assert.equal(rules.modeFromNativeMessage({
    protocol: 2,
    type: "hotkey",
    vietnamese: false
  }), "english");
  assert.equal(rules.modeFromNativeMessage({ ok: true }), null);
  assert.equal(rules.modeFromNativeMessage({
    protocol: 1,
    event: "mode-changed",
    mode: "english"
  }), null);
});

test("hostname validation matches what the native host accepts", () => {
  assert.equal(rules.isValidHostname("sub.example-1.com"), true);
  for (const bad of ["", "my_app.local", "[::1]", "bad host", "a".repeat(254), undefined]) {
    assert.equal(rules.isValidHostname(bad), false, String(bad));
  }
});

test("the options page accepts URLs, wildcards and names with diacritics", () => {
  assert.equal(rules.parseHostnameInput("https://Example.com/path?q=1"), "example.com");
  assert.equal(rules.parseHostnameInput(" example.com/ "), "example.com");
  assert.equal(rules.parseHostnameInput("*.example.com"), "example.com");
  assert.equal(rules.parseHostnameInput("localhost:3000"), "localhost");
  assert.equal(rules.parseHostnameInput("tiếngviệt.vn"), "xn--tingvit-5t4cyc.vn");
  for (const bad of ["", "   ", "bad host", "chrome://settings", "http://[::1]/", "my_app.local"]) {
    assert.equal(rules.parseHostnameInput(bad), "", bad);
  }
});

test("matchRule reports which parent domain governs a hostname", () => {
  const configured = [{ hostname: "facebook.com", route: "english" }];
  assert.deepEqual({ ...rules.matchRule("www.facebook.com", configured) },
    { hostname: "facebook.com", route: "english" });
  assert.equal(rules.matchRule("facebook.com.evil.test", configured), null);
});

test("a default rule is kept only as an exception under a hard parent", () => {
  const configured = rules.normalizeRules([
    { hostname: "example.com", route: "english" },
    { hostname: "chat.example.com", route: "default" },
    { hostname: "deep.chat.example.com", route: "default" },
    { hostname: "orphan.test", route: "default" },
    { hostname: "bad.test", route: "nonsense" }
  ]);
  assert.deepEqual(configured.map((rule) => rule.hostname), ["chat.example.com", "example.com"]);
  assert.equal(rules.routeForHostname("www.example.com", configured), "english");
  assert.equal(rules.routeForHostname("chat.example.com", configured), "default");
  assert.equal(rules.routeForHostname("x.chat.example.com", configured), "default");
  assert.equal(rules.hasHardParent("chat.example.com", configured), true);
  assert.equal(rules.hasHardParent("example.com", configured), false);
  // Removing the parent leaves nothing for the exception to exempt.
  assert.deepEqual(
    [...rules.normalizeRules(configured.filter((rule) => rule.hostname !== "example.com"))],
    []
  );
});

test("normalized values are reused instead of normalized again", () => {
  const configured = rules.normalizeRules([{ hostname: "Example.com", route: "tsf" }]);
  assert.equal(rules.normalizeRules(configured), configured);
  const modes = rules.normalizeDomainModes({ "example.com": "english" });
  assert.equal(rules.normalizeDomainModes(modes), modes);
});

test("scope candidates stop at the registrable domain", () => {
  assert.deepEqual(rules.scopeCandidates("m.news.example.com"),
    ["m.news.example.com", "news.example.com", "example.com"]);
  assert.deepEqual(rules.scopeCandidates("www.example.com.vn"),
    ["www.example.com.vn", "example.com.vn"]);
  assert.deepEqual(rules.scopeCandidates("example.com"), ["example.com"]);
  assert.deepEqual(rules.scopeCandidates("localhost"), ["localhost"]);
  assert.deepEqual(rules.scopeCandidates("192.168.1.10"), ["192.168.1.10"]);
  assert.deepEqual(rules.scopeCandidates("[::1]"), []);
});

test("open .vn second-level domains are never offered as a scope", () => {
  assert.deepEqual(rules.scopeCandidates("www.foo.id.vn"), ["www.foo.id.vn", "foo.id.vn"]);
  assert.deepEqual(rules.scopeCandidates("app.foo.io.vn"), ["app.foo.io.vn", "foo.io.vn"]);
  assert.deepEqual(rules.scopeCandidates("foo.ai.vn"), ["foo.ai.vn"]);
  // Elsewhere these are ordinary registrable names.
  assert.deepEqual(rules.scopeCandidates("www.id.me"), ["www.id.me", "id.me"]);
});

test("the default scope follows the governing rule, or the whole site for www", () => {
  assert.equal(rules.defaultScope("www.facebook.com", []), "facebook.com");
  assert.equal(rules.defaultScope("chat.example.com", []), "chat.example.com");
  assert.equal(rules.defaultScope("www.chat.example.com", [
    { hostname: "example.com", route: "english" }
  ]), "example.com");
  assert.equal(rules.defaultScope("www.com.vn", []), "www.com.vn");
});

test("applyRoute makes the chosen route effective for the hostname", () => {
  const pairs = (list) => list.map((rule) => `${rule.hostname}=${rule.route}`);
  const site = rules.applyRoute([], "www.facebook.com", "facebook.com", "english");
  assert.deepEqual(pairs(site), ["facebook.com=english"]);

  // "Remember V/E" on a subdomain of a hard rule becomes an exception.
  const exception = rules.applyRoute(site, "www.facebook.com", "www.facebook.com", "default");
  assert.deepEqual(pairs(exception), ["facebook.com=english", "www.facebook.com=default"]);
  assert.equal(rules.routeForHostname("www.facebook.com", exception), "default");
  assert.equal(rules.routeForHostname("m.facebook.com", exception), "english");

  // A site-wide choice replaces more specific rules on the same chain, but
  // leaves sibling subdomains alone.
  const mixed = rules.normalizeRules([
    ...exception,
    { hostname: "m.facebook.com", route: "tsf" }
  ]);
  const widened = rules.applyRoute(mixed, "www.facebook.com", "facebook.com", "tsf");
  assert.deepEqual(pairs(widened), ["facebook.com=tsf", "m.facebook.com=tsf"]);

  // Choosing the default at the rule's own scope simply removes it.
  assert.deepEqual(pairs(rules.applyRoute(site, "www.facebook.com", "facebook.com", "default")), []);
  // A scope that does not cover the hostname changes nothing.
  assert.deepEqual(pairs(rules.applyRoute(site, "www.facebook.com", "voz.vn", "tsf")), pairs(site));
});

test("the shortcut cycles default, English, TSF", () => {
  assert.equal(rules.nextRoute("default"), "english");
  assert.equal(rules.nextRoute("english"), "tsf");
  assert.equal(rules.nextRoute("tsf"), "default");
});

test("badge status reflects hard rules before remembered modes", () => {
  const hard = [{ hostname: "example.com", route: "english" }];
  const modes = { "example.com": "vietnamese", "editor.test": "english" };
  assert.equal(rules.statusForContext(false, "example.com", hard, modes), "off");
  assert.equal(rules.statusForContext(true, "www.example.com", hard, modes), "hard-english");
  assert.equal(rules.statusForContext(true, "x.test", [{ hostname: "x.test", route: "tsf" }], {}), "tsf");
  assert.equal(rules.statusForContext(true, "example.com", [], modes), "vietnamese");
  assert.equal(rules.statusForContext(true, "editor.test", [], modes), "english");
  assert.equal(rules.statusForContext(true, "other.test", [], modes), "none");
  assert.equal(rules.statusForContext(true, "", hard, modes), "none");
});

test("release tags are compared with the running version number by number", () => {
  assert.equal(rules.versionFromTag("v0.3.0"), "0.3.0");
  assert.equal(rules.versionFromTag("1.2.3.4"), "1.2.3.4");
  for (const tag of ["", null, "nightly", "v1.2.3-beta", "1.2.3.4.5", "v1..2", "<b>1</b>"]) {
    assert.equal(rules.versionFromTag(tag), "", String(tag));
  }
  assert.equal(rules.isNewerVersion("0.3.0", "0.2.0"), true);
  assert.equal(rules.isNewerVersion("v0.10.0", "0.9.9"), true);
  assert.equal(rules.isNewerVersion("0.2.0.1", "0.2.0"), true);
  assert.equal(rules.isNewerVersion("0.2", "0.2.0"), false);
  assert.equal(rules.isNewerVersion("0.2.0", "0.2.0"), false);
  assert.equal(rules.isNewerVersion("0.1.9", "0.2.0"), false);
  assert.equal(rules.isNewerVersion("", "0.2.0"), false);
  assert.equal(rules.isNewerVersion("0.3.0", undefined), false);
});

test("a tab maps to its website or to the browser's own pages", () => {
  const site = (url, status = "complete") => rules.siteForTab({ url, status });
  assert.equal(site("https://Sub.Example.com/path"), "sub.example.com");
  for (const url of ["chrome://newtab/", "edge://settings/", "about:home", "about:blank",
    "file:///C:/a.html", "chrome-extension://abc/options.html"]) {
    assert.equal(site(url), rules.INTERNAL_HOSTNAME, url);
  }
  assert.equal(site("chrome://newtab/", "loading"), rules.INTERNAL_HOSTNAME);
  // Rejected by the host, unknown, or a new tab on its way to a website.
  for (const url of ["http://[::1]:3000/", "http://my_app.local/", "", undefined]) {
    assert.equal(site(url), "", String(url));
  }
  assert.equal(site("about:blank", "loading"), "");
  assert.equal(rules.siteForTab(undefined), "");
});

test("the browser's own pages take rules but cannot be typed as a domain", () => {
  const internal = rules.INTERNAL_HOSTNAME;
  assert.equal(rules.isValidHostname(internal), true);
  assert.equal(rules.isValidHostname("browser:other"), false);
  assert.equal(rules.parseHostnameInput(internal), "");
  assert.deepEqual(rules.scopeCandidates(internal), [internal]);
  const hard = rules.applyRoute([], internal, internal, "english");
  assert.equal(rules.statusForContext(true, internal, hard, {}), "hard-english");
  assert.equal(rules.statusForContext(true, "example.com", hard, {}), "none");
});

test("undoing a change leaves later edits of other domains alone", () => {
  const pairs = (list) => list.map((rule) => `${rule.hostname}=${rule.route}`);
  const before = rules.normalizeRules([
    { hostname: "example.com", route: "english" },
    { hostname: "chat.example.com", route: "default" },
    { hostname: "voz.vn", route: "tsf" }
  ]);
  // Removing the parent also drops the exception that depended on it.
  const after = rules.normalizeRules(before.filter((rule) => rule.hostname !== "example.com"));
  assert.deepEqual(pairs(after), ["voz.vn=tsf"]);
  const now = rules.normalizeRules([
    { hostname: "voz.vn", route: "english" }, { hostname: "new.test", route: "tsf" }
  ]);
  assert.deepEqual(pairs(rules.revertRules(now, before, after)),
    ["chat.example.com=default", "example.com=english", "new.test=tsf", "voz.vn=english"]);

  // An added rule goes away again, an overwritten one gets its old route back.
  const added = rules.normalizeRules([...before, { hostname: "new.test", route: "tsf" }]);
  assert.deepEqual(pairs(rules.revertRules(added, before, added)), pairs(before));
  const changed = rules.normalizeRules([...before, { hostname: "voz.vn", route: "english" }]);
  assert.deepEqual(pairs(rules.revertRules(changed, before, changed)), pairs(before));
});

test("lists are ordered by website, each followed by its subdomains", () => {
  assert.deepEqual(rules.sortBySite(["voz.vn", "m.facebook.com", "example.com.vn", "facebook.com",
    "business.facebook.com", "figma.com", rules.INTERNAL_HOSTNAME, "a.business.facebook.com"]),
  [rules.INTERNAL_HOSTNAME, "example.com.vn", "facebook.com", "business.facebook.com",
    "a.business.facebook.com", "m.facebook.com", "figma.com", "voz.vn"]);
});

test("only Vietnamese names are shown in their own letters", () => {
  const shown = (name) => rules.displayHostname(name);
  assert.equal(shown("xn--tingvit-5t4cyc.vn"), "tiếngviệt.vn");
  assert.equal(shown("www.xn--bo-mi-xqa5384c.vn"), "www.báo-mới.vn");
  assert.equal(shown("xn--trng-i-hc-ugb95om83ppqaxg.edu.vn"), "trường-đại-học.edu.vn");
  for (const name of ["example.com", "192.168.1.1", "", rules.INTERNAL_HOSTNAME,
    // Cyrillic letters that look like apple.com, German, and malformed names.
    "xn--80ak6aa92e.com", "xn--mnchen-3ya.de", "xn--facebook-.com", "xn--.vn", "xn--99999999999.vn"]) {
    assert.equal(shown(name), name);
  }
});
