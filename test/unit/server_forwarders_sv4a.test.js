// read-when: Changing one of the old paths SV4a forwards to src/server (real paths, review files), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/real_paths.js": ["../../src/server/store/real-paths.ts"],
  "../../src/service/review_files.js": ["../../src/server/store/review-files.ts"]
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
