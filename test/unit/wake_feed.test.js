// read-when: Changing the wake feed that tells a session's monitor about ready transitions (src/service/wake_feed.js), or when its tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = require("../../src/shared/protocol.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const stateDir = require("../../src/service/state_dir.js");
const routes = require("../../src/service/routes.js");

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
