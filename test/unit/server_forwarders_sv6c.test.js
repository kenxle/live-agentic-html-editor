// read-when: Changing one of the old paths SV6c forwards to src/server/menu-bar, or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// The old path also hands out the file's name and the menu's limit, one
// constant from each of two other modules.
test("src/service/summary.js holds every name of summary.ts and the two constants, and is an ordinary object", () => {
  const forwarder = require("../../src/service/summary.js");
  const names = Object.keys(require("../../src/server/menu-bar/summary.ts"));
  assert.deepEqual(Object.keys(forwarder).sort(), names.concat("SUMMARY_FILE", "LIST_MAX").sort());
  assert.equal(forwarder.SUMMARY_FILE, "summary.json");
  assert.equal(forwarder.LIST_MAX, 8);
  assert.equal(forwarder.SUMMARY_VERSION, 1);
  forwarder.createSummary = "replaced";
  assert.equal(forwarder.createSummary, "replaced");
});
