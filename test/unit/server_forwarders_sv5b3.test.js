// read-when: Changing one of the old paths SV5b3 forwards to src/server/http, or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/routes.js": ["../../src/server/http/routes.ts", "../../src/server/http/route-match.ts"]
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

test("what callers read through the old path is there", () => {
  const forwarder = require("../../src/service/routes.js");
  for (const name of [
    "HANDLERS", "CATALOG_HANDLERS", "SITE_HANDLERS", "SUMMARY_HANDLERS", "handlerFor", "matchRoute",
    "matchSiteRoute", "matchSummaryRoute", "matchCatalogRoute", "isSummaryPath", "isCatalogPath"
  ]) {
    assert.ok(forwarder[name] !== undefined, name);
  }
});
