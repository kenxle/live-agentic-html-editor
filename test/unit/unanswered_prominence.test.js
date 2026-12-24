// read-when: Changing how cards signal that nobody has picked up the reviewer's comments, or when its tests fail.

// Making it obvious when nobody is picking up the reviewer's comments.
//
// Ken, 2026-09-16, looking at "Stored · nobody has picked this up, 10m": "active
// boxes should change color if they haven't been picked up after a certain
// amount of time. something with more prominence should tell you to go check
// your agent or assign a new one to this doc."
//
// Spec: docs/features/20260916.04_unanswered_prominence/01_spec_unanswered_prominence.md
//
// What the rail draws and says is tested in
// test/unit/browser/review-layer/rail/ (status-words, card-wait, overdue-notice
// and rail), and in a real browser in test/browser/rail_agent_liveness.spec.js.
// Here is what the helper hands the page for the message a reviewer copies.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = require("../../src/contract/agent-liveness.ts");
const agentSessions = Object.assign({}, require("../../src/server/sessions/agent-sessions.ts"), require("../../src/server/sessions/liveness.ts"));
const stateDir = require("../../src/server/store/state-dir.ts");
const watchersModule = require("../../src/server/sessions/watchers.ts");

const LIVENESS = protocol.AGENT_LIVENESS;
const NOW = Date.parse("2026-09-16T20:00:00.000Z");

function agoIso(ms) {
  return new Date(NOW - ms).toISOString();
}

test("the helper's liveness answer names the session and whether --state-dir is needed, and holds no path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-prominence-"));
  const store = agentSessions.createStore({
    dir: dir,
    watchers: watchersModule.createWatchers({
      probe: () => Promise.resolve({ listening: false, supported: true })
    })
  });
  store.create({ id: "s_hand" });
  const out = store.liveness("s_hand", { unanswered: 1, oldestUnansweredAt: agoIso(60000), oldestUnansweredItem: "itm_a" });
  assert.equal(out[LIVENESS.FIELD.SESSION_ID], "s_hand");
  assert.equal(out[LIVENESS.FIELD.STATE_DIR_FLAG], stateDir.flagFor(dir) !== null);
  assert.equal(out[LIVENESS.FIELD.OLDEST_ITEM], "itm_a");
  assert.equal(Object.prototype.hasOwnProperty.call(out, "takeover_command"), false);
  assert.equal(JSON.stringify(out).includes(dir), false, "the state directory's path never reaches the page");

  // The pure half, with no store behind it, claims no session.
  const bare = agentSessions.livenessFrom({ session: { handoff_rev: 0 }, unanswered: 0, nowMs: NOW });
  assert.equal(bare[LIVENESS.FIELD.SESSION_ID], null);
  assert.equal(bare[LIVENESS.FIELD.STATE_DIR_FLAG], false);
  assert.equal(bare[LIVENESS.FIELD.OLDEST_ITEM], null);
});
