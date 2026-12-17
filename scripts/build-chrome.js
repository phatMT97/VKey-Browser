// SPDX-License-Identifier: GPL-3.0-only
// Builds the Chromium package: an unpacked copy plus a zip of it. The manifest
// keeps its "key" so the extension ID stays the one VKeyBrowserHost allows.
const path = require("node:path");
const { root, readManifest, writeExtension, zipDirectory } = require("./package.js");

const output = path.resolve(process.argv[2] || path.join(root, "dist", "chrome"));
const manifest = readManifest();
const zipPath = path.join(path.dirname(output), `vkey-browser-chrome-${manifest.version}.zip`);

writeExtension(output, manifest);
const files = zipDirectory(output, zipPath);
console.log(`Chromium extension built at ${output}`);
console.log(`Packed ${files.length} files into ${zipPath}`);
