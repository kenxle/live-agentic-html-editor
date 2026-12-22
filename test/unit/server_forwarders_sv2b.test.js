// read-when: Changing one of the old paths SV2b forwards to src/server (links, styles, menu bar), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/markdown_links.js": [
    "../../src/server/sites/home-boundary.ts",
    "../../src/server/rendering/markdown-links.ts"
  ],
  "../../src/service/styles.js": [
    "../../src/server/rendering/style-check.ts",
    "../../src/server/rendering/style-files.ts",
    "../../src/server/rendering/style-install.ts",
    "../../src/server/rendering/styles.ts"
  ],
  "../../src/service/menubar.js": [
    "../../src/server/menu-bar/build.ts",
    "../../src/server/menu-bar/app.ts",
    "../../src/server/menu-bar/rebuild-tick.ts"
  ]
};

for (const [old, modules] of Object.entries(FORWARDERS)) {
  test(old.replace("../../", "") + " holds every name of its modules, and is an ordinary object", () => {
    const forwarder = require(old);
    const names = modules.flatMap((file) => Object.keys(require(file)));
    assert.equal(new Set(names).size, names.length, "no two modules export one name");
    assert.deepEqual(Object.keys(forwarder).sort(), names.sort());
    const first = names[0];
    const real = forwarder[first];
    forwarder[first] = "replaced";
    assert.equal(forwarder[first], "replaced");
    forwarder[first] = real;
  });
}
