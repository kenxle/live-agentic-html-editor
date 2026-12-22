// read-when: Changing one of the old paths SV3a forwards to src/server (auth, agent sessions), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/auth.js": [
    "../../src/server/http/auth.ts",
    "../../src/server/http/catalog-check.ts",
    "../../src/server/http/site-check.ts",
    "../../src/server/http/proof.ts"
  ],
  "../../src/service/agent_sessions.js": [
    "../../src/server/sessions/agent-sessions.ts",
    "../../src/server/sessions/session-names.ts",
    "../../src/server/sessions/monitor-files.ts",
    "../../src/server/sessions/liveness.ts",
    "../../src/server/sessions/command-block.ts"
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
