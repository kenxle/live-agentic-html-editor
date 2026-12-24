// read-when: Changing the wake feed that tells a session's monitor about ready transitions (src/service/wake_feed.js), or when its tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/json-object.ts"), require("../../src/contract/safe-id.ts"), require("../../src/contract/service-contract.ts"), require("../../src/contract/helper-address.ts"), require("../../src/contract/review-write.ts"), require("../../src/contract/site-addresses.ts"), require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/request-checks.ts"), require("../../src/contract/error-body.ts"), require("../../src/contract/events.ts"), require("../../src/contract/flush.ts"), require("../../src/contract/replies.ts"), require("../../src/contract/script-tag.ts"), require("../../src/contract/agent-commands.ts"), require("../../src/contract/agent-liveness.ts"), require("../../src/contract/library.ts"));
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const routes = Object.assign({}, require("../../src/server/http/routes.ts"), require("../../src/server/http/route-match.ts"));

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-wake-"));
}

test("the feed exists, empty, from the moment the session does", () => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir: dir });
  const session = store.create({ id: "s_armed" });

  const file = stateDir.wakeLogPath(dir, session.id);
  assert.ok(fs.existsSync(file), "a tail can be armed before any work exists");
  assert.equal(fs.readFileSync(file, "utf8"), "");
});

// ---------------------------------------------------------------------------
// The route that feeds it
// ---------------------------------------------------------------------------
