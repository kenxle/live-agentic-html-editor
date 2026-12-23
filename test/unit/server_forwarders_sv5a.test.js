// read-when: Changing one of the old paths SV5a forwards to src/server/library, or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/catalog_requests.js": [
    "../../src/server/library/requests.ts",
    "../../src/server/library/attach.ts"
  ],
  "../../src/service/catalog_store.js": ["../../src/server/library/store.ts"],
  "../../src/service/catalog_launch.js": [
    "../../src/server/library/launch.ts",
    "../../src/server/library/launch-handoff.ts"
  ],
  "../../src/service/catalog_page.js": ["../../src/server/library/page.ts"]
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
