// SPDX-License-Identifier: GPL-3.0-only
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const i18n = require("../src/i18n.js");

const source = (name) => fs.readFileSync(path.resolve(__dirname, "../src", name), "utf8");

test("every language defines the same messages", () => {
  const reference = Object.keys(i18n.MESSAGES.vi).sort();
  for (const language of i18n.LANGUAGES) {
    assert.deepEqual(Object.keys(i18n.MESSAGES[language]).sort(), reference, language);
    for (const [key, text] of Object.entries(i18n.MESSAGES[language])) {
      assert.ok(text.trim().length > 0, `${language}.${key}`);
      // Placeholders must line up, or a translation silently drops a value.
      assert.deepEqual(
        (text.match(/\$\d/g) || []).sort(),
        (i18n.MESSAGES.vi[key].match(/\$\d/g) || []).sort(),
        `${language}.${key}`
      );
    }
  }
});

test("substitutions fill placeholders and unknown languages fall back", () => {
  assert.equal(i18n.t("en", "ruleSaved", ["example.com"]), "Hard rule saved for example.com");
  assert.equal(i18n.t("fr", "add"), i18n.MESSAGES.vi.add);
  assert.equal(i18n.t("en", "rejected", []), "VKey rejected the context: ");
  assert.equal(i18n.t("en", "no-such-key"), "no-such-key");
  assert.equal(i18n.normalizeLanguage("en"), "en");
  assert.equal(i18n.normalizeLanguage(undefined), "vi");
});

test("every message referenced by the pages and scripts exists", () => {
  const used = new Set();
  for (const page of ["popup.html", "options.html"]) {
    for (const match of source(page).matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) used.add(match[1]);
  }
  for (const script of ["popup.js", "options.js"]) {
    for (const match of source(script).matchAll(/\bt\("([A-Za-z]+)"/g)) used.add(match[1]);
    for (const match of source(script).matchAll(/\["[a-z]+", "(option[A-Za-z]+)"\]/g)) used.add(match[1]);
  }
  for (const match of source("background.js").matchAll(/title: "(title[A-Za-z]+)"/g)) used.add(match[1]);
  assert.ok(used.size > 40, `only found ${used.size} message keys`);
  const missing = [...used].filter((key) => !(key in i18n.MESSAGES.vi));
  assert.deepEqual(missing, []);
  // Nothing translated is left unused either, apart from keys chosen at runtime.
  const dynamic = new Set(["noMatches", "noRules"]);
  const unused = Object.keys(i18n.MESSAGES.vi).filter((key) => !used.has(key) && !dynamic.has(key));
  assert.deepEqual(unused, []);
});
