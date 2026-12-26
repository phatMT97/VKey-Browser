// SPDX-License-Identifier: GPL-3.0-only
// Runs src/background.js against an in-memory stand-in for the extension API.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const rules = require("../src/rules.js");
const i18n = require("../src/i18n.js");

const backgroundSource = fs.readFileSync(
  path.resolve(__dirname, "../src/background.js"),
  "utf8"
);

function eventTarget() {
  const listeners = [];
  return {
    addListener(listener) { listeners.push(listener); },
    emit(...args) { return listeners.map((listener) => listener(...args)); }
  };
}

async function flushTasks() {
  for (let index = 0; index < 8; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// options: local/session/sync seed data, url of the active tab, focused,
// storageDelay (ms) to make the first reads slow, connectFails to simulate a
// missing native host, wakeEvent / wakeStorageChange / wakeMessage to deliver
// an event during startup (the reply to the message is in wakeReply),
// userAgent/brands/tabExtra/chromeExtra to vary browser detection,
// version of the running extension, latestTag of the newest GitHub release
// (none by default, which GitHub answers with 404), fetchFails for no network.
async function startBackground(options = {}) {
  const data = {
    local: { enabled: true, rules: [], ...options.local },
    session: { ...options.session },
    sync: { ...options.sync }
  };
  const state = {
    url: options.url || "https://example.com/editor",
    focused: options.focused !== false,
    incognito: options.incognito === true,
    openWindows: [{ id: 1, incognito: options.incognito === true }],
    now: 1_000_000,
    connectAttempts: 0,
    connectFails: options.connectFails === true,
    syncSetFails: false,
    latestTag: options.latestTag,
    fetchFails: options.fetchFails === true
  };
  const fetches = [];
  const storageChanged = eventTarget();
  const posted = [];
  const badges = [];
  const ports = [];
  const intervals = [];
  const timers = [];
  const events = {
    onInstalled: eventTarget(),
    onStartup: eventTarget(),
    onMessage: eventTarget(),
    onConnect: eventTarget(),
    onActivated: eventTarget(),
    onUpdated: eventTarget(),
    onRemoved: eventTarget(),
    onFocusChanged: eventTarget(),
    onWindowRemoved: eventTarget(),
    onCommand: eventTarget()
  };

  const makeStorage = (area) => {
    const store = data[area];
    const wait = () => (options.storageDelay
      ? new Promise((resolve) => setTimeout(resolve, options.storageDelay))
      : Promise.resolve());
    return {
      async get(defaults) {
        await wait();
        return { ...defaults, ...store };
      },
      async set(values) {
        if (area === "sync" && state.syncSetFails) throw new Error("QUOTA_BYTES_PER_ITEM quota exceeded");
        const changes = {};
        for (const [key, value] of Object.entries(values)) {
          if (JSON.stringify(store[key]) === JSON.stringify(value)) continue;
          changes[key] = { oldValue: store[key], newValue: value };
          store[key] = value;
        }
        if (Object.keys(changes).length) storageChanged.emit(changes, area);
      },
      async remove(key) {
        if (!(key in store)) return;
        const changes = { [key]: { oldValue: store[key] } };
        delete store[key];
        storageChanged.emit(changes, area);
      }
    };
  };

  const activeTab = () => ({ id: 7, active: true, url: state.url, incognito: state.incognito, ...options.tabExtra });
  const api = {
    runtime: {
      connectNative() {
        state.connectAttempts += 1;
        const port = {
          onMessage: eventTarget(),
          onDisconnect: eventTarget(),
          disconnected: false,
          disconnect() { port.disconnected = true; },
          unanswered: 0,
          postMessage(message) { posted.push(message); port.unanswered += 1; }
        };
        ports.push(port);
        if (state.connectFails) {
          api.runtime.lastError = { message: "Specified native messaging host not found." };
          setImmediate(() => port.onDisconnect.emit(port));
        }
        return port;
      },
      onInstalled: events.onInstalled,
      onStartup: events.onStartup,
      onMessage: events.onMessage,
      onConnect: events.onConnect,
      getManifest() { return { version: options.version || "0.2.0" }; },
      lastError: null
    },
    storage: {
      local: makeStorage("local"),
      session: makeStorage("session"),
      sync: makeStorage("sync"),
      onChanged: storageChanged
    },
    windows: {
      WINDOW_ID_NONE: -1,
      async getLastFocused() { return { id: 1, focused: state.focused }; },
      async getAll() { return state.openWindows; },
      onRemoved: events.onWindowRemoved,
      onFocusChanged: events.onFocusChanged
    },
    tabs: {
      async query() { return [activeTab()]; },
      onActivated: events.onActivated,
      onUpdated: events.onUpdated,
      onRemoved: events.onRemoved
    },
    action: {
      async setBadgeText(details) { badges.push({ ...details }); },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle(details) { badges.push({ ...details }); }
    },
    commands: { onCommand: events.onCommand }
  };

  vm.runInNewContext(backgroundSource, {
    browser: api,
    // Chromium exposes `chrome` next to `browser`; chromeExtra adds vendor
    // namespaces such as chrome.coccoc.
    chrome: options.chromeExtra ? { ...api, ...options.chromeExtra } : undefined,
    VKeyRules: rules,
    VKeyI18n: i18n,
    navigator: {
      userAgent: options.userAgent || "Mozilla/5.0 Chrome/140.0",
      userAgentData: options.brands ? { brands: options.brands } : undefined
    },
    Date: { now: () => state.now },
    async fetch(url) {
      fetches.push(url);
      if (state.fetchFails) throw new TypeError("Failed to fetch");
      const found = state.latestTag !== undefined;
      return {
        ok: found,
        status: found ? 200 : 404,
        async json() { return found ? { tag_name: state.latestTag } : { message: "Not Found" }; }
      };
    },
    URL,
    Promise,
    setTimeout(callback, delay) {
      const timer = { callback, at: state.now + delay };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) {
      if (timers.includes(timer)) timers.splice(timers.indexOf(timer), 1);
    },
    setInterval(callback) { intervals.push(callback); },
    console
  }, { filename: "background.js" });
  // The event that woke the worker is delivered as soon as its listeners
  // exist, which is before the first storage read has finished.
  if (options.wakeEvent) events.onActivated.emit({ tabId: 7, windowId: 1 });
  // A settings write from the options page can be what wakes the worker: the
  // stored value is already the new one when the change event is delivered.
  if (options.wakeStorageChange) storageChanged.emit(options.wakeStorageChange, "local");
  let wakeReply;
  if (options.wakeMessage) {
    events.onMessage.emit(options.wakeMessage, {}, (value) => { wakeReply = value; });
  }
  await flushTasks();
  if (options.storageDelay) {
    await new Promise((resolve) => setTimeout(resolve, options.storageDelay * 3));
    await flushTasks();
  }

  // Advances the fake clock, running the timers that come due on the way.
  const wait = async (milliseconds) => {
    const end = state.now + milliseconds;
    for (;;) {
      const [next] = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      state.now = next.at;
      next.callback();
      await flushTasks();
    }
    state.now = end;
  };

  return {
    data,
    state,
    posted,
    badges,
    fetches,
    events,
    // The same storage areas the popup and options page write to.
    storage: api.storage,
    windows: api.windows,
    wakeReply,
    flushTasks,
    wait,
    get port() { return ports.at(-1); },
    // Delivers a message from the native host on the current connection.
    async native(message) {
      ports.at(-1).onMessage.emit(message);
      await flushTasks();
    },
    // Answers like the real host: one reply per message, in order, with the
    // hotkey event in the reply to the newest one.
    async reply(message) {
      const port = ports.at(-1);
      for (; port.unanswered > 1; port.unanswered -= 1) port.onMessage.emit({ ok: true });
      port.unanswered = 0;
      port.onMessage.emit(message);
      await flushTasks();
    },
    // Advances the fake clock and fires the heartbeat interval once.
    async tick(milliseconds = 2000) {
      await wait(milliseconds);
      for (const callback of intervals) callback();
      await flushTasks();
    },
    // Sends a runtime message the way the popup or options page would.
    async message(payload) {
      let reply;
      let resolveReply;
      const replied = new Promise((resolve) => { resolveReply = resolve; });
      const [keepOpen] = events.onMessage.emit(payload, {}, (value) => {
        reply = value;
        resolveReply();
      });
      if (keepOpen === true) await replied;
      await flushTasks();
      return reply;
    },
    // Opens the popup, which takes the focus from the page, and returns a
    // function that closes it again. The focus follows 200 ms later.
    async openPopup() {
      const popup = { name: "popup", onDisconnect: eventTarget() };
      state.focused = false;
      events.onConnect.emit(popup);
      await flushTasks();
      return async () => {
        popup.onDisconnect.emit(popup);
        await flushTasks();
        await wait(200);
        state.focused = true;
      };
    },
    lastBadgeText() {
      return badges.filter((entry) => "text" in entry).at(-1);
    },
    lastTitle() {
      return badges.filter((entry) => "title" in entry).at(-1);
    }
  };
}

module.exports = { startBackground, flushTasks };
