// read-when: Changing one of the old paths SV2a forwards to src/server (the event log, the wake feed, review.json, self-stop, old page servers, addresses), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/log.js": [
    "../../src/server/store/helper-log.ts",
    "../../src/server/store/event-log.ts"
  ],
  "../../src/service/wake_feed.js": ["../../src/server/sessions/wake-feed.ts"],
  "../../src/service/review_writer.js": ["../../src/server/store/review-writer.ts"],
  "../../src/service/self_stop.js": ["../../src/server/system/state-id.ts", "../../src/server/system/self-stop.ts"],
  "../../src/service/static_servers.js": [
    "../../src/server/sites/static-servers.ts",
    "../../src/server/sites/folder-pages.ts"
  ],
  "../../src/service/addresses.js": ["../../src/server/sites/addresses.ts"]
};

for (const [old, modules] of Object.entries(FORWARDERS)) {
  test(old.replace("../../", "") + " holds every name of its modules", () => {
    const forwarder = require(old);
    const names = modules.flatMap((file) => Object.keys(require(file)));
    assert.equal(new Set(names).size, names.length, "no two modules export one name");
    assert.deepEqual(Object.keys(forwarder).sort(), names.sort());
    // One module behind a path is required as it is; two or more are copied into
    // an ordinary object, which callers and tests may write to.
    if (modules.length === 1) return;
    const first = names[0];
    const real = forwarder[first];
    forwarder[first] = "replaced";
    assert.equal(forwarder[first], "replaced");
    forwarder[first] = real;
  });
}
