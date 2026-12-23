// read-when: Changing one of the old paths SV4c forwards to src/server (answers, review.json), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const STORE = "../../src/server/store/";
const FORWARDERS = {
  "../../src/service/projection.js": ["projection", "projector", "review-projection", "review-fold"],
  "../../src/service/replies.js": ["replies", "reply-files"],
  "../../src/service/handled_check.js": ["handled-check", "page-verdict", "page-reading"],
  "../../src/service/review_owners.js": ["review-owners"]
};

for (const [old, names] of Object.entries(FORWARDERS)) {
  test(old.replace("../../", "") + " holds every name of its modules", () => {
    const forwarder = require(old);
    const modules = names.map((name) => require(STORE + name + ".ts"));
    const exported = modules.flatMap((module) => Object.keys(module));
    assert.equal(new Set(exported).size, exported.length, "no two modules export one name");
    assert.deepEqual(Object.keys(forwarder).sort(), exported.sort());
    if (modules.length === 1) return;
    const real = forwarder[exported[0]];
    forwarder[exported[0]] = "replaced";
    assert.equal(forwarder[exported[0]], "replaced");
    forwarder[exported[0]] = real;
  });
}
