// SPDX-License-Identifier: GPL-3.0-only
const test = require("node:test");
const assert = require("node:assert/strict");
const { startBackground } = require("./harness.js");

const ENGLISH_RULE = { hostname: "example.com", route: "english" };
const modeChanged = (hostname, mode) => ({ protocol: 2, event: "mode-changed", hostname, mode });

test("native hotkey result is remembered in session storage and republished", async () => {
  const background = await startBackground();
  assert.equal(background.posted.at(-1).protocol, 2);
  assert.equal(background.posted.at(-1).mode, "default");

  await background.native(modeChanged("example.com", "english"));

  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "english" });
  assert.equal(background.posted.at(-1).mode, "english");
});

test("disabled routing clears the native browser context", async () => {
  const background = await startBackground({ local: { enabled: false, rules: [ENGLISH_RULE] } });

  assert.equal(background.posted.at(-1).focused, false);
  assert.equal(background.posted.at(-1).route, "default");
  assert.equal(background.posted.at(-1).mode, "default");
  // Nothing is routed while paused, so the hostname stays in the browser.
  assert.equal(background.posted.at(-1).hostname, "");
});

test("hard English rule ignores native hotkey results", async () => {
  const background = await startBackground({ local: { rules: [ENGLISH_RULE] } });
  await background.native(modeChanged("example.com", "vietnamese"));

  assert.equal(background.data.session.domainModes, undefined);
  assert.equal(background.posted.at(-1).route, "english");
  assert.equal(background.posted.at(-1).mode, "default");
});

test("hotkey event keeps the hostname captured by the native host", async () => {
  const background = await startBackground();
  await background.native(modeChanged("other.example.com", "vietnamese"));

  assert.deepEqual(
    { ...background.data.session.domainModes },
    { "other.example.com": "vietnamese" }
  );
  // The active tab is still example.com, so republishing does not leak the
  // remembered mode from other.example.com into its context.
  assert.equal(background.posted.at(-1).hostname, "example.com");
  assert.equal(background.posted.at(-1).mode, "default");
});

test("a tab event that wakes the worker never publishes before rules are loaded", async () => {
  const background = await startBackground({
    local: { rules: [ENGLISH_RULE] },
    storageDelay: 20,
    wakeEvent: true
  });
  assert.ok(background.posted.length > 0);
  assert.deepEqual([...new Set(background.posted.map((message) => message.route))], ["english"]);
  assert.equal(background.state.connectAttempts, 1);
});

test("hostnames the native host would reject are sent as an unfocused context", async () => {
  for (const url of ["http://[::1]:3000/", "http://my_app.local/"]) {
    const background = await startBackground({ url });
    assert.equal(background.posted.at(-1).hostname, "", url);
    assert.equal(background.posted.at(-1).focused, false, url);
  }
});

test("an unfocused browser window clears its context", async () => {
  const background = await startBackground({ focused: false });
  assert.equal(background.posted.at(-1).focused, false);
  assert.equal(background.posted.at(-1).hostname, "");
});

test("a rejected context is reported as rejected, not as a lost connection", async () => {
  const background = await startBackground();
  await background.native({ ok: false, error: "browser_allowlist" });
  assert.deepEqual({ ...(await background.message({ type: "get-native-status" })) },
    { status: "rejected", error: "browser_allowlist" });
  await background.native({ ok: true });
  assert.equal((await background.message({ type: "get-native-status" })).status, "connected");
});

test("a missing native host is retried with a growing delay", async () => {
  const background = await startBackground({ connectFails: true });
  assert.equal(background.state.connectAttempts, 1);
  assert.equal(background.posted.length, 1);

  // Delays double from 2 s: retries land at 2 s, 6 s, 14 s and 30 s.
  const attempts = [];
  for (let second = 2; second <= 30; second += 2) {
    await background.tick(2000);
    attempts.push(background.state.connectAttempts);
  }
  assert.deepEqual(attempts, [2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5]);

  // Opening the popup asks for the status, which retries immediately.
  const status = await background.message({ type: "get-native-status" });
  assert.equal(status.status, "error");
  assert.match(status.error, /not found/);
  assert.equal(background.state.connectAttempts, 6);
});

test("the delay resets once the native host answers", async () => {
  const background = await startBackground({ connectFails: true });
  await background.tick(2000);
  await background.tick(4000);
  assert.equal(background.state.connectAttempts, 3);

  background.state.connectFails = false;
  await background.tick(8000);
  assert.equal(background.state.connectAttempts, 4);
  await background.native({ ok: true });

  // The host goes away again: the first retry is back to 2 s.
  background.state.connectFails = true;
  background.port.onDisconnect.emit(background.port);
  await background.tick(2000);
  assert.equal(background.state.connectAttempts, 5);
});

test("the heartbeat keeps publishing while connected", async () => {
  const background = await startBackground();
  const before = background.posted.length;
  await background.tick();
  await background.tick();
  assert.equal(background.posted.length, before + 2);
  assert.equal(background.state.connectAttempts, 1);
});

test("browser detection covers browsers that send Chrome's user agent", async () => {
  const cases = [
    [{}, "chrome.exe"],
    [{ userAgent: "Mozilla/5.0 Chrome/140.0 Edg/140.0" }, "msedge.exe"],
    [{ userAgent: "Mozilla/5.0 Gecko/20100101 Firefox/140.0" }, "firefox.exe"],
    [{ userAgent: "Mozilla/5.0 Chrome/140.0 OPR/120.0" }, "opera.exe"],
    [{ brands: [{ brand: "Brave", version: "140" }, { brand: "Chromium", version: "140" }] }, "brave.exe"],
    [{ tabExtra: { vivExtData: "{}" } }, "vivaldi.exe"],
    // Cốc Cốc 156 reports itself as Google Chrome everywhere except for its
    // own extension namespace.
    [{ chromeExtra: { coccoc: {} }, brands: [{ brand: "Google Chrome", version: "156" }] }, "browser.exe"],
    [{ userAgent: "Mozilla/5.0 coc_coc_browser/93.0 Chrome/87.0" }, "browser.exe"]
  ];
  for (const [options, expected] of cases) {
    const background = await startBackground(options);
    assert.equal(background.posted.at(-1).browser, expected);
  }
});

test("the badge shows the state of the active tab", async () => {
  const hard = await startBackground({ local: { rules: [ENGLISH_RULE] } });
  assert.deepEqual(hard.lastBadgeText(), { tabId: 7, text: "EN" });
  assert.equal(hard.lastTitle().title, "VKey Browser — example.com: English (hard)");

  const learned = await startBackground();
  assert.equal(learned.lastBadgeText().text, "");
  await learned.native(modeChanged("example.com", "vietnamese"));
  assert.equal(learned.lastBadgeText().text, "V");

  const paused = await startBackground({ local: { enabled: false, language: "en" } });
  assert.equal(paused.lastBadgeText().text, "OFF");
  assert.equal(paused.lastTitle().title, "VKey Browser — paused");
});

test("the badge is not rewritten when nothing changed", async () => {
  const background = await startBackground({ local: { rules: [ENGLISH_RULE] } });
  const before = background.badges.length;
  await background.tick();
  await background.tick();
  assert.equal(background.badges.length, before);

  // Navigation clears the badge in the browser, so it is set again.
  background.events.onUpdated.emit(7, { status: "complete" }, { id: 7, active: true });
  await background.flushTasks();
  assert.ok(background.badges.length > before);
});

test("rule changes from the popup or options page are republished", async () => {
  const background = await startBackground();
  assert.equal(background.posted.at(-1).route, "default");

  await background.storage.local.set({ rules: [{ hostname: "example.com", route: "tsf" }] });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).route, "tsf");
  assert.equal(background.lastBadgeText().text, "TSF");

  await background.storage.local.set({ enabled: false });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).focused, false);
  assert.equal(background.lastBadgeText().text, "OFF");
});

test("the shortcut cycles the rule that governs the active tab", async () => {
  const background = await startBackground({ url: "https://www.example.com/" });
  const press = async () => {
    background.events.onCommand.emit("cycle-route");
    await background.flushTasks();
    return background.data.local.rules.map((rule) => `${rule.hostname}=${rule.route}`);
  };
  // A bare www host gets a site-wide rule, and later presses keep editing it.
  assert.deepEqual(await press(), ["example.com=english"]);
  assert.equal(background.posted.at(-1).route, "english");
  assert.deepEqual(await press(), ["example.com=tsf"]);
  assert.deepEqual(await press(), []);
  assert.equal(background.posted.at(-1).route, "default");
});

test("pressing the shortcut twice in a row counts twice", async () => {
  const background = await startBackground();
  background.events.onCommand.emit("cycle-route");
  background.events.onCommand.emit("cycle-route");
  await background.flushTasks();
  assert.deepEqual(background.data.local.rules.map((rule) => rule.route), ["tsf"]);
});

test("remembered modes move to local storage when they should survive a restart", async () => {
  const background = await startBackground({
    session: { domainModes: { "example.com": "english" } }
  });
  await background.storage.local.set({ persistModes: true });
  await background.flushTasks();
  assert.deepEqual({ ...background.data.local.domainModes }, { "example.com": "english" });
  assert.equal(background.data.session.domainModes, undefined);

  await background.native(modeChanged("example.com", "vietnamese"));
  assert.deepEqual({ ...background.data.local.domainModes }, { "example.com": "vietnamese" });
  assert.equal(background.data.session.domainModes, undefined);

  // A fresh worker (browser restart) reads them back from local storage.
  const restarted = await startBackground({
    local: { persistModes: true, domainModes: { "example.com": "vietnamese" } }
  });
  assert.equal(restarted.posted.at(-1).mode, "vietnamese");

  await background.storage.local.set({ persistModes: false });
  await background.flushTasks();
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });
  assert.equal("domainModes" in background.data.local, false);
});

test("turning sync on merges both rule sets and later edits are pushed", async () => {
  const background = await startBackground({
    local: { rules: [{ hostname: "example.com", route: "tsf" }] },
    sync: { rules: [ENGLISH_RULE, { hostname: "voz.vn", route: "english" }] }
  });
  const pairs = (list) => list.map((rule) => `${rule.hostname}=${rule.route}`);

  await background.storage.local.set({ syncRules: true });
  await background.flushTasks();
  // Union of both sides; this device wins the conflict on example.com.
  assert.deepEqual(pairs(background.data.local.rules), ["example.com=tsf", "voz.vn=english"]);
  assert.deepEqual(pairs(background.data.sync.rules), ["example.com=tsf", "voz.vn=english"]);
  assert.equal(background.posted.at(-1).route, "tsf");

  await background.storage.local.set({ rules: [{ hostname: "voz.vn", route: "english" }] });
  await background.flushTasks();
  assert.deepEqual(pairs(background.data.sync.rules), ["voz.vn=english"]);

  // A change arriving from another device replaces the local rules.
  await background.storage.sync.set({ rules: [ENGLISH_RULE] });
  await background.flushTasks();
  assert.deepEqual(pairs(background.data.local.rules), ["example.com=english"]);
  assert.equal(background.posted.at(-1).route, "english");
});

test("sync stays off unless enabled and reports quota errors", async () => {
  const background = await startBackground({ sync: { rules: [ENGLISH_RULE] } });
  await background.storage.sync.set({ rules: [{ hostname: "example.com", route: "tsf" }] });
  await background.storage.local.set({ rules: [{ hostname: "voz.vn", route: "english" }] });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).route, "default");
  assert.equal(background.data.sync.rules.length, 1);

  await background.storage.local.set({ syncRules: true });
  await background.flushTasks();
  background.state.syncSetFails = true;
  await background.storage.local.set({ rules: [] });
  await background.flushTasks();
  assert.match(background.data.local.syncError, /quota/i);
  // The local change still applied even though the push failed.
  assert.deepEqual([...background.data.local.rules], []);
});

test("settings switched while the worker was asleep still take effect", async () => {
  // The worker starts because of the write, so storage already holds the new
  // value by the time the change event reaches it.
  const persisting = await startBackground({
    local: { persistModes: true },
    session: { domainModes: { "example.com": "english" } },
    wakeStorageChange: { persistModes: { oldValue: false, newValue: true } }
  });
  assert.deepEqual({ ...persisting.data.local.domainModes }, { "example.com": "english" });
  assert.equal(persisting.data.session.domainModes, undefined);
  assert.equal(persisting.posted.at(-1).mode, "english");

  const unpersisting = await startBackground({
    local: { persistModes: false, domainModes: { "example.com": "vietnamese" } },
    wakeStorageChange: { persistModes: { oldValue: true, newValue: false } }
  });
  assert.deepEqual({ ...unpersisting.data.session.domainModes }, { "example.com": "vietnamese" });
  assert.equal("domainModes" in unpersisting.data.local, false);
  assert.equal(unpersisting.posted.at(-1).mode, "vietnamese");

  const syncing = await startBackground({
    local: { syncRules: true, rules: [{ hostname: "voz.vn", route: "english" }] },
    sync: { rules: [ENGLISH_RULE] },
    wakeStorageChange: { syncRules: { oldValue: false, newValue: true } }
  });
  assert.deepEqual(syncing.data.local.rules.map((rule) => rule.hostname), ["example.com", "voz.vn"]);
  assert.deepEqual(syncing.data.sync.rules.map((rule) => rule.hostname), ["example.com", "voz.vn"]);
  assert.equal(syncing.posted.at(-1).route, "english");
});

test("a mode set while the switch to keep modes is still being handled is not lost", async () => {
  // The worker starts because of the message; the switch was a moment earlier,
  // so its change event arrives after the mode has been saved.
  const switched = async (persistModes, voz, change) => {
    const background = await startBackground({
      local: { persistModes, ...voz.local },
      session: voz.session,
      wakeMessage: { type: "set-mode", hostname: "example.com", mode: "vietnamese" }
    });
    background.storage.onChanged.emit({ persistModes: change }, "local");
    await background.flushTasks();
    return background.data;
  };
  const voz = { domainModes: { "voz.vn": "english" } };
  const both = { "voz.vn": "english", "example.com": "vietnamese" };

  const kept = await switched(true, { session: voz }, { oldValue: false, newValue: true });
  assert.deepEqual({ ...kept.local.domainModes }, both);
  assert.equal("domainModes" in kept.session, false);

  const dropped = await switched(false, { local: voz }, { oldValue: true, newValue: false });
  assert.deepEqual({ ...dropped.session.domainModes }, both);
  assert.equal("domainModes" in dropped.local, false);
});

test("synced rules changed elsewhere while this browser was closed are not lost", async () => {
  const pairs = (list) => list.map((rule) => `${rule.hostname}=${rule.route}`);
  const voz = { hostname: "voz.vn", route: "english" };
  const github = { hostname: "github.com", route: "english" };

  // Only the other device changed: take its list, including its deletions.
  const behind = await startBackground({
    local: { syncRules: true, rules: [voz, ENGLISH_RULE], syncBase: [voz, ENGLISH_RULE] },
    sync: { rules: [voz, github] }
  });
  assert.deepEqual(pairs(behind.data.local.rules), ["github.com=english", "voz.vn=english"]);
  assert.equal(behind.posted.at(-1).route, "default");
  // A later local edit is pushed on top of that, not over it.
  await behind.storage.local.set({ rules: [voz, github, { hostname: "a.test", route: "tsf" }] });
  await behind.flushTasks();
  assert.deepEqual(pairs(behind.data.sync.rules), ["a.test=tsf", "github.com=english", "voz.vn=english"]);

  // Only this device changed while offline: publish ours, including deletions.
  const ahead = await startBackground({
    local: { syncRules: true, rules: [voz], syncBase: [voz, github] },
    sync: { rules: [voz, github] }
  });
  assert.deepEqual(pairs(ahead.data.sync.rules), ["voz.vn=english"]);
  assert.deepEqual(pairs(ahead.data.local.rules), ["voz.vn=english"]);

  // Both changed: nothing is dropped, and this device wins the conflict.
  const diverged = await startBackground({
    local: { syncRules: true, rules: [voz, { hostname: "example.com", route: "tsf" }], syncBase: [voz] },
    sync: { rules: [voz, github, ENGLISH_RULE] }
  });
  const merged = ["example.com=tsf", "github.com=english", "voz.vn=english"];
  assert.deepEqual(pairs(diverged.data.local.rules), merged);
  assert.deepEqual(pairs(diverged.data.sync.rules), merged);
  assert.deepEqual(pairs(diverged.data.local.syncBase), merged);
});

test("a rule added while the synced rules are being read is not lost", async () => {
  const voz = { hostname: "voz.vn", route: "english" };
  const github = { hostname: "github.com", route: "english" };
  const background = await startBackground({
    local: { syncRules: true, rules: [voz], syncBase: [voz] }, sync: { rules: [voz] }
  });
  const { get } = background.storage.sync;
  background.storage.sync.get = async (defaults) => {
    background.storage.sync.get = get;
    const remote = await get(defaults);
    await background.storage.local.set({ rules: [voz, ENGLISH_RULE] });
    return remote;
  };
  await background.storage.sync.set({ rules: [voz, github] });
  await background.flushTasks();
  const all = ["example.com", "github.com", "voz.vn"];
  assert.deepEqual(background.data.local.rules.map((rule) => rule.hostname), all);
  assert.deepEqual(background.data.sync.rules.map((rule) => rule.hostname), all);
  assert.equal(background.posted.at(-1).route, "english");
});

test("turning sync off forgets the agreement so turning it on merges again", async () => {
  const background = await startBackground({
    local: { syncRules: true, rules: [ENGLISH_RULE], syncBase: [ENGLISH_RULE] },
    sync: { rules: [ENGLISH_RULE] }
  });
  await background.storage.local.set({ syncRules: false });
  await background.flushTasks();
  assert.equal("syncBase" in background.data.local, false);

  await background.storage.sync.set({ rules: [{ hostname: "voz.vn", route: "english" }] });
  await background.storage.local.set({ syncRules: true });
  await background.flushTasks();
  assert.deepEqual(background.data.local.rules.map((rule) => rule.hostname), ["example.com", "voz.vn"]);
});

test("forgetting a site drops only its remembered mode", async () => {
  const background = await startBackground({
    session: { domainModes: { "example.com": "english", "voz.vn": "vietnamese" } }
  });
  assert.equal(background.posted.at(-1).mode, "english");

  assert.equal((await background.message({ type: "forget-mode", hostname: "example.com" })).ok, true);
  assert.deepEqual({ ...background.data.session.domainModes }, { "voz.vn": "vietnamese" });
  assert.equal(background.posted.at(-1).mode, "default");

  await background.message({ type: "forget-all-modes" });
  assert.deepEqual({ ...background.data.session.domainModes }, {});
});

test("the latest release tag is fetched once a day and stored for the pages", async () => {
  const background = await startBackground({ latestTag: "v0.3.0" });
  assert.deepEqual(background.fetches, [
    "https://api.github.com/repos/phatMT97/VKey-Browser/releases/latest"
  ]);
  assert.equal(background.data.local.latestVersion, "0.3.0");
  assert.equal(background.data.local.updateNextCheckAt, background.state.now + 24 * 60 * 60 * 1000);

  // Heartbeats inside the day do not ask again; the first one after it does.
  await background.tick(23 * 60 * 60 * 1000);
  assert.equal(background.fetches.length, 1);
  background.state.latestTag = "v0.4.0";
  await background.tick(60 * 60 * 1000);
  assert.equal(background.fetches.length, 2);
  assert.equal(background.data.local.latestVersion, "0.4.0");

  // A worker that restarts inside the day reads the stored time and stays quiet.
  const restarted = await startBackground({
    latestTag: "v0.5.0",
    local: { latestVersion: "0.3.0", updateNextCheckAt: 1_000_000 + 60_000 }
  });
  assert.equal(restarted.fetches.length, 0);
  assert.equal(restarted.data.local.latestVersion, "0.3.0");
});

test("a failed update check keeps the last known release and retries later", async () => {
  const offline = await startBackground({ fetchFails: true, local: { latestVersion: "0.3.0" } });
  assert.equal(offline.fetches.length, 1);
  assert.equal(offline.data.local.latestVersion, "0.3.0");
  assert.equal(offline.data.local.updateNextCheckAt, offline.state.now + 60 * 60 * 1000);
  await offline.tick(59 * 60 * 1000);
  assert.equal(offline.fetches.length, 1);
  offline.state.fetchFails = false;
  offline.state.latestTag = "v0.4.0";
  await offline.tick(60 * 1000);
  assert.equal(offline.data.local.latestVersion, "0.4.0");

  // No release published, or a tag that is not a version: nothing is stored
  // and GitHub is left alone for a day.
  for (const latestTag of [undefined, "nightly"]) {
    const background = await startBackground({ latestTag });
    assert.equal("latestVersion" in background.data.local, false);
    assert.equal(background.data.local.updateNextCheckAt, background.state.now + 24 * 60 * 60 * 1000);
  }

  // A stored time far in the future (the clock was wrong once) is not trusted.
  const skewed = await startBackground({
    latestTag: "v0.3.0",
    local: { updateNextCheckAt: 1_000_000 + 400 * 24 * 60 * 60 * 1000 }
  });
  await skewed.tick(24 * 60 * 60 * 1000);
  assert.equal(skewed.data.local.latestVersion, "0.3.0");
});

test("the shortcut does nothing while routing is paused", async () => {
  const background = await startBackground({ local: { enabled: false } });
  background.events.onCommand.emit("cycle-route");
  await background.flushTasks();
  assert.deepEqual([...background.data.local.rules], []);
});

test("modes learned in incognito never reach local storage or normal tabs", async () => {
  const background = await startBackground({
    incognito: true,
    local: { persistModes: true, domainModes: { "voz.vn": "english" } }
  });
  await background.reply({ ok: true });
  await background.tick();
  await background.reply(modeChanged("example.com", "vietnamese"));

  assert.deepEqual({ ...background.data.local.domainModes }, { "voz.vn": "english" });
  assert.deepEqual({ ...background.data.session.privateModes }, { "example.com": "vietnamese" });
  assert.equal(background.posted.at(-1).mode, "vietnamese");
  assert.equal(background.lastBadgeText().text, "V");

  // Normal modes still apply in incognito; private ones do not leak out.
  background.state.url = "https://voz.vn/";
  await background.tick();
  assert.equal(background.posted.at(-1).mode, "english");
  background.state.url = "https://example.com/";
  background.state.incognito = false;
  await background.tick();
  assert.equal(background.posted.at(-1).mode, "default");
});

test("a hotkey is attributed to the tab it was pressed in, not the next one", async () => {
  // Same website, incognito first: the switch is published before the answer
  // that carries the hotkey arrives.
  const leaving = await startBackground({ incognito: true, local: { persistModes: true } });
  await leaving.reply({ ok: true });
  leaving.state.incognito = false;
  await leaving.tick();
  await leaving.reply(modeChanged("example.com", "english"));
  assert.equal(leaving.data.local.domainModes, undefined);
  assert.deepEqual({ ...leaving.data.session.privateModes }, { "example.com": "english" });

  const entering = await startBackground();
  await entering.reply({ ok: true });
  entering.state.incognito = true;
  await entering.tick();
  await entering.reply(modeChanged("example.com", "english"));
  assert.deepEqual({ ...entering.data.session.domainModes }, { "example.com": "english" });
  assert.equal(entering.data.session.privateModes, undefined);
});

test("private modes go away with the last incognito window or when forgotten", async () => {
  const seed = { incognito: true, session: { privateModes: { "example.com": "english" } } };
  const background = await startBackground(seed);
  assert.equal(background.posted.at(-1).mode, "english");
  background.events.onWindowRemoved.emit(2);
  await background.flushTasks();
  assert.deepEqual({ ...background.data.session.privateModes }, { "example.com": "english" });
  background.state.openWindows = [{ id: 3, incognito: false }];
  background.events.onWindowRemoved.emit(1);
  await background.flushTasks();
  assert.deepEqual({ ...background.data.session.privateModes }, {});

  const forgotten = await startBackground(seed);
  await forgotten.message({ type: "forget-mode", hostname: "example.com" });
  assert.deepEqual({ ...forgotten.data.session.privateModes }, {});
  assert.equal(forgotten.posted.at(-1).mode, "default");
});

test("websites with nothing remembered use the chosen default mode", async () => {
  const background = await startBackground({
    local: { rules: [{ hostname: "hard.test", route: "english" }] },
    session: { domainModes: { "voz.vn": "vietnamese" } }
  });
  assert.equal(background.posted.at(-1).mode, "default");
  await background.storage.local.set({ defaultMode: "english" });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).mode, "english");
  // It is a fallback, not something learned: no badge, nothing stored.
  assert.equal(background.lastBadgeText().text, "");
  assert.deepEqual({ ...background.data.session.domainModes }, { "voz.vn": "vietnamese" });

  background.state.url = "https://voz.vn/";
  await background.tick();
  assert.equal(background.posted.at(-1).mode, "vietnamese");
  background.state.url = "https://hard.test/";
  await background.tick();
  assert.equal(background.posted.at(-1).mode, "default");
});

test("a mode can be set without the hotkey", async () => {
  const background = await startBackground();
  const set = async (extra) => ({ ...(await background.message({
    type: "set-mode", hostname: "example.com", mode: "vietnamese", ...extra })) });
  assert.deepEqual(await set(), { ok: true });
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });
  assert.equal(background.posted.at(-1).mode, "vietnamese");

  assert.equal((await set({ mode: "default" })).ok, false);
  assert.equal((await set({ hostname: "bad_host" })).ok, false);
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });

  await set({ mode: "english", incognito: true });
  assert.deepEqual({ ...background.data.session.privateModes }, { "example.com": "english" });
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });
});

test("a mode that contradicts the last hotkey is sent on a new connection", async () => {
  const background = await startBackground();
  const first = background.port;
  await background.reply(modeChanged("example.com", "english"));
  await background.tick();
  // Following the hotkey needs no new connection.
  assert.equal(background.state.connectAttempts, 1);

  await background.message({ type: "set-mode", hostname: "example.com", mode: "vietnamese" });
  assert.equal(first.disconnected, true);
  assert.equal(background.state.connectAttempts, 2);
  assert.equal(background.posted.at(-1).mode, "vietnamese");
  await background.tick();
  assert.equal(background.state.connectAttempts, 2);
});

test("an event pushed between replies belongs to the last answered context", async () => {
  const background = await startBackground({ incognito: true });
  await background.reply({ ok: true });
  // The switch to a normal window is sent but not answered yet.
  background.state.incognito = false;
  await background.tick();
  await background.native({ ...modeChanged("example.com", "english"), push: true });
  assert.deepEqual({ ...background.data.session.privateModes }, { "example.com": "english" });
  assert.equal(background.data.session.domainModes, undefined);

  // The push did not use up a reply: the next one still pairs correctly.
  await background.reply({ ok: true });
  await background.native({ ...modeChanged("example.com", "vietnamese"), push: true });
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });
});

test("forgotten modes can be brought back", async () => {
  const background = await startBackground({
    session: {
      domainModes: { "example.com": "english", "voz.vn": "vietnamese" },
      privateModes: { "private.test": "english" }
    }
  });
  background.state.openWindows = [{ id: 1, incognito: false }, { id: 2, incognito: true }];
  const { forgotten } = await background.message({ type: "forget-all-modes" });
  assert.deepEqual({ ...background.data.session.domainModes }, {});
  assert.deepEqual({ ...background.data.session.privateModes }, {});

  // Learned again before the undo: the newer mode stays.
  await background.native(modeChanged("example.com", "vietnamese"));
  await background.message({ type: "restore-modes", forgotten });
  assert.deepEqual({ ...background.data.session.domainModes },
    { "example.com": "vietnamese", "voz.vn": "vietnamese" });
  assert.deepEqual({ ...background.data.session.privateModes }, { "private.test": "english" });

  // Undoing after the last incognito window is gone does not revive its modes.
  const late = await background.message({ type: "forget-mode", hostname: "private.test" });
  background.state.openWindows = [{ id: 1, incognito: false }];
  await background.message({ type: "restore-modes", forgotten: late.forgotten });
  assert.deepEqual({ ...background.data.session.privateModes }, {});

  assert.equal((await background.message({ type: "restore-modes" })).ok, true);
  assert.equal(Object.keys(background.data.session.domainModes).length, 2);
});

test("a hotkey reported after routing was paused is still remembered", async () => {
  const background = await startBackground();
  await background.storage.local.set({ enabled: false });
  await background.flushTasks();
  await background.reply(modeChanged("example.com", "vietnamese"));
  assert.deepEqual({ ...background.data.session.domainModes }, { "example.com": "vietnamese" });
});

test("a context without a website is sent once instead of on every beat", async () => {
  const background = await startBackground();
  const sent = async () => {
    const before = background.posted.length;
    await background.tick();
    await background.tick();
    return background.posted.length - before;
  };
  assert.equal(await sent(), 2);
  await background.storage.local.set({ enabled: false });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).focused, false);
  assert.equal(await sent(), 0);

  await background.storage.local.set({ enabled: true });
  await background.flushTasks();
  assert.equal(background.posted.at(-1).focused, true);
  background.state.focused = false;
  assert.equal(await sent(), 1);
  assert.equal(await sent(), 0);

  // A new connection starts with a host that has not been told anything.
  background.port.onDisconnect.emit(background.port);
  await background.tick();
  assert.equal(background.state.connectAttempts, 2);
  assert.equal(await sent(), 0);
  assert.equal(background.posted.at(-1).focused, false);
});

test("a mode chosen in the popup applies as soon as the page has the focus back", async () => {
  const background = await startBackground();
  await background.reply(modeChanged("example.com", "english"));
  const first = background.port;

  // Taking the focus makes even an older host report a pending hotkey.
  const closePopup = await background.openPopup();
  assert.equal(background.posted.at(-1).focused, false);
  await background.message({ type: "set-mode", hostname: "example.com", mode: "vietnamese" });
  // The clean connection is made while the popup is still open.
  assert.equal(first.disconnected, true);
  assert.equal(background.state.connectAttempts, 2);

  await closePopup();
  assert.equal(background.posted.at(-1).focused, false);
  // No heartbeat and no event from the browser: the extension looks by itself.
  await background.wait(100);
  assert.equal(background.posted.at(-1).focused, true);
  assert.equal(background.posted.at(-1).mode, "vietnamese");
  assert.equal(background.state.connectAttempts, 2);
});

test("a browser that stays in the background is soon left alone", async () => {
  const background = await startBackground();
  let looks = 0;
  const { getLastFocused } = background.windows;
  background.windows.getLastFocused = () => { looks += 1; return getLastFocused(); };
  background.state.focused = false;
  await background.tick();
  await background.wait(60_000);
  assert.equal(looks, 41);
});

test("the badge warns while VKey cannot be reached", async () => {
  const background = await startBackground({
    connectFails: true, local: { rules: [ENGLISH_RULE], language: "en" }
  });
  assert.equal(background.lastBadgeText().text, "!");
  assert.equal(background.lastTitle().title, "VKey Browser — not working with VKey, click to see why");
  assert.equal(background.data.session.nativeState.status, "error");
  // Retries that fail as well change nothing the user can see.
  const before = background.badges.length;
  await background.tick();
  await background.tick(4000);
  assert.equal(background.state.connectAttempts, 3);
  assert.equal(background.badges.length, before);

  await background.storage.local.set({ enabled: false });
  await background.flushTasks();
  assert.equal(background.lastBadgeText().text, "OFF");
  await background.storage.local.set({ enabled: true });

  background.state.connectFails = false;
  await background.tick(8000);
  await background.reply({ ok: true });
  assert.equal(background.lastBadgeText().text, "EN");
  assert.deepEqual({ ...background.data.session.nativeState }, { status: "connected", error: "" });

  await background.reply({ ok: false, error: "browser_allowlist" });
  assert.equal(background.lastBadgeText().text, "!");

  // A worker that restarts does not start over with "connecting".
  const restarted = await startBackground({
    session: { nativeState: { status: "error", error: "Native host has exited." } }
  });
  assert.equal(restarted.lastBadgeText().text, "!");
  await restarted.reply({ ok: true });
  assert.equal(restarted.lastBadgeText().text, "");
});

test("a page that wakes the worker learns why VKey cannot be reached", async () => {
  // The retry fails like the last time, so no change will follow this answer.
  const nativeState = { status: "error", error: "Specified native messaging host not found." };
  const background = await startBackground({
    connectFails: true, session: { nativeState }, wakeMessage: { type: "get-native-status" }
  });
  assert.deepEqual({ ...background.wakeReply }, nativeState);
  assert.equal(background.state.connectAttempts, 1);
});

test("modes saved in quick succession are all kept", async () => {
  const background = await startBackground();
  const setMode = (hostname) =>
    background.message({ type: "set-mode", hostname, mode: "english" });
  // The third one arrives while the change event of the first is still waiting
  // behind the second.
  const third = new Promise((resolve) => {
    let sent = false;
    background.storage.onChanged.addListener((changes) => {
      if (!changes.domainModes || sent) return;
      sent = true;
      resolve(setMode("three.test"));
    });
  });
  await Promise.all([setMode("one.test"), setMode("two.test"), third]);
  assert.deepEqual({ ...background.data.session.domainModes },
    { "one.test": "english", "two.test": "english", "three.test": "english" });
});

test("coming back to the browser retries without waiting out a long delay", async () => {
  const background = await startBackground({ connectFails: true });
  for (let beat = 0; beat < 15; beat += 1) await background.tick();
  const attempts = background.state.connectAttempts;
  await background.tick();
  assert.equal(background.state.connectAttempts, attempts);

  background.events.onFocusChanged.emit(-1);
  await background.flushTasks();
  assert.equal(background.state.connectAttempts, attempts);
  background.events.onFocusChanged.emit(1);
  await background.flushTasks();
  assert.equal(background.state.connectAttempts, attempts + 1);
  // Right after an attempt there is nothing new to find out.
  background.events.onFocusChanged.emit(1);
  await background.flushTasks();
  assert.equal(background.state.connectAttempts, attempts + 1);
});

test("setting the clock back does not stop the retries", async () => {
  const background = await startBackground({ connectFails: true });
  background.state.now -= 24 * 60 * 60 * 1000;
  await background.tick();
  assert.equal(background.state.connectAttempts, 2);
});

test("the browser's own pages are routed only once something is set for them", async () => {
  const background = await startBackground({
    url: "chrome://newtab/", local: { defaultMode: "english" }
  });
  assert.equal(background.posted.at(-1).focused, false);
  assert.equal(background.posted.at(-1).hostname, "");

  await background.message({ type: "set-mode", hostname: "browser:internal", mode: "vietnamese" });
  assert.deepEqual({ ...background.posted.at(-1) }, {
    protocol: 2, browser: "chrome.exe", hostname: "browser:internal",
    route: "default", mode: "vietnamese", focused: true
  });
  assert.equal(background.lastBadgeText().text, "V");
  // From here on the hotkey is remembered, for every such page.
  await background.reply(modeChanged("browser:internal", "english"));
  background.state.url = "about:blank";
  await background.tick();
  assert.equal(background.posted.at(-1).mode, "english");

  await background.message({ type: "forget-mode", hostname: "browser:internal" });
  assert.equal(background.posted.at(-1).focused, false);

  background.events.onCommand.emit("cycle-route");
  await background.flushTasks();
  assert.equal(background.posted.at(-1).hostname, "browser:internal");
  assert.equal(background.posted.at(-1).route, "english");
  assert.equal(background.lastTitle().title,
    "VKey Browser — Tab mới & trang nội bộ: English (hard)");
});
