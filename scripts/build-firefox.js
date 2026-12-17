// SPDX-License-Identifier: GPL-3.0-only
const path = require("node:path");
const { root, readManifest, writeExtension } = require("./package.js");

const output = path.resolve(process.argv[2] || path.join(root, "dist", "firefox"));
const manifest = readManifest();

delete manifest.key;
delete manifest.minimum_chrome_version;
manifest.background = { scripts: ["src/rules.js", "src/i18n.js", "src/background.js"] };
manifest.browser_specific_settings = {
  gecko: {
    id: "browser@vkey.phatmt97.github.io",
    strict_min_version: "121.0"
  }
};

writeExtension(output, manifest);
console.log(`Firefox extension built at ${output}`);
