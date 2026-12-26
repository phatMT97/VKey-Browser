// SPDX-License-Identifier: GPL-3.0-only
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

test("root manifest is a valid Chromium MV3 package with VKey icons", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, require("../package.json").version);
  assert.equal(manifest.background.service_worker, "src/background.js");
  assert.equal("scripts" in manifest.background, false);
  assert.equal("browser_specific_settings" in manifest, false);
  for (const relative of new Set([manifest.background.service_worker, ...Object.values(manifest.icons)])) {
    assert.equal(fs.existsSync(path.join(root, relative)), true, `${relative} must exist`);
  }
  assert.deepEqual(manifest.action.default_icon, manifest.icons);
  const digest = crypto.createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest();
  const extensionId = [...digest.subarray(0, 16)]
    .map((byte) => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15)))
    .join("");
  assert.equal(extensionId, "ccmggbcabaknpjielbiioolpfnpfgkbi");
});

test("manifest asks only for the permissions the code uses and declares the shortcut", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["nativeMessaging", "storage", "tabs"]);
  assert.equal(typeof manifest.commands["cycle-route"].description, "string");
  const background = fs.readFileSync(path.join(root, "src", "background.js"), "utf8");
  assert.match(background, /command === "cycle-route"/);
  // The worker pulls in its helpers itself; the pages load them with <script>.
  assert.match(background, /importScripts\("rules\.js", "i18n\.js"\)/);
  for (const page of ["popup.html", "options.html"]) {
    const html = fs.readFileSync(path.join(root, "src", page), "utf8");
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(scripts, ["rules.js", "i18n.js", "ui.js", page.replace(".html", ".js")]);
  }
});

test("Chromium build produces an unpacked copy and a readable zip", (context) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "vkey-browser-chrome-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const result = spawnSync(process.execPath,
    [path.join(root, "scripts", "build-chrome.js"), path.join(output, "chrome")],
    { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const built = JSON.parse(fs.readFileSync(path.join(output, "chrome", "manifest.json"), "utf8"));
  assert.equal(built.key, manifest.key);

  // Walk the central directory and inflate every entry back to its source.
  const zip = fs.readFileSync(path.join(output, `vkey-browser-chrome-${manifest.version}.zip`));
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let cursor = zip.readUInt32LE(end + 16);
  const names = [];
  for (let index = 0; index < count; index += 1) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const data = zlib.inflateRawSync(zip.subarray(dataStart, dataStart + compressedSize));
    assert.deepEqual(data, fs.readFileSync(path.join(output, "chrome", name)), name);
    names.push(name);
    cursor += 46 + nameLength;
  }
  for (const required of ["manifest.json", "src/background.js", "src/i18n.js", "assets/icon-128.png"]) {
    assert.ok(names.includes(required), `${required} must be in the zip`);
  }
});

test("Firefox build uses MV3 background scripts without a service worker", (context) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "vkey-browser-firefox-"));
  context.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "build-firefox.js"), output], {
    encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr);
  const firefox = JSON.parse(fs.readFileSync(path.join(output, "manifest.json"), "utf8"));
  assert.equal(firefox.manifest_version, 3);
  assert.deepEqual(firefox.background.scripts, ["src/rules.js", "src/i18n.js", "src/background.js"]);
  assert.equal("service_worker" in firefox.background, false);
  assert.equal("key" in firefox, false);
  assert.equal("minimum_chrome_version" in firefox, false);
  for (const script of firefox.background.scripts) {
    assert.equal(fs.existsSync(path.join(output, script)), true, `${script} must exist`);
  }
  assert.equal(firefox.browser_specific_settings.gecko.id, "browser@vkey.phatmt97.github.io");
  assert.equal(fs.existsSync(path.join(output, "assets", "icon-128.png")), true);
});
