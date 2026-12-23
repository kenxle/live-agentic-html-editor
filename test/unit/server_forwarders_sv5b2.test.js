// read-when: Changing one of the old paths SV5b2 forwards to src/server/store, or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/reviews.js": ["../../src/server/store/reviews.ts", "../../src/server/store/window-table.ts"]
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
  const forwarder = require("../../src/service/reviews.js");
  for (const name of [
    "createReviews", "mintToken", "mintReviewId", "HEARTBEAT_SECONDS", "QUIET_HEARTBEAT_SECONDS", "RESCAN_INTERVAL_MS",
    "STALE_AFTER_MS", "QUIET_STALE_AFTER_MS", "LIVE_WINDOW_MS", "readLiveHolders", "liveReviewerSentence"
  ]) {
    assert.ok(forwarder[name] !== undefined, name);
  }
});
