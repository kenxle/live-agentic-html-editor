// read-when: Changing one of the old paths SV4b forwards to src/server (the page routes, rebuild), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const SITES = "../../src/server/sites/";
const FORWARDERS = {
  "../../src/service/page_routes.js": [
    "site-registry", "page-paths", "recorded-files", "gone-worktree", "moved-page", "old-origins", "page-files",
    "file-review", "page-records", "named-files", "page-render", "site-render", "served-tag", "page-answers",
    "page-routes", "lahe-pages"
  ].map((name) => SITES + name + ".ts"),
  "../../src/service/rebuild.js": [SITES + "rebuild.ts"]
};

for (const [old, modules] of Object.entries(FORWARDERS)) {
  test(old.replace("../../", "") + " holds every name of its modules", () => {
    const forwarder = require(old);
    const names = modules.flatMap((file) => Object.keys(require(file)));
    assert.equal(new Set(names).size, names.length, "no two modules export one name");
    assert.deepEqual(Object.keys(forwarder).sort(), names.sort());
    if (modules.length === 1) return;
    const real = forwarder[names[0]];
    forwarder[names[0]] = "replaced";
    assert.equal(forwarder[names[0]], "replaced");
    forwarder[names[0]] = real;
  });
}
