// read-when: Changing how the rail decides an agent is listening, stalled or gone, or the hand-off message built from that, or when its tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { routeRow } = require("../helpers/contract_doc.js");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = require("../../src/shared/protocol.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const routes = require("../../src/service/routes.js");
const record = require("../../src/shared/record.js");
const overlay = require("../../src/layer/overlay.js");

const NOW = Date.parse("2026-08-18T12:00:00.000Z");
const LIVENESS = protocol.AGENT_LIVENESS;
const STATE = protocol.AGENT_LIVENESS.STATE;

function agoMs(ms) {
  return new Date(NOW - ms).toISOString();
}

// ---------------------------------------------------------------------------
// What the helper is allowed to say, computed from the machine
// ---------------------------------------------------------------------------
//
// The question the rail answers is "has anything come back?", so these tests are
// about elapsed times and about which evidence is allowed to change the wording.
// The old states (watching, working, unattended) reported on our own plumbing,
// which is not a thing the reviewer can act on and not a thing they asked.

test("an agent that is mid-task is not an alarm, however long the queue behind it", () => {
  // Ten minutes with the agent demonstrably running commands is a busy agent,
  // not a missing one. The wait is still on the line; it is just explained.
  const out = agentSessions.livenessFrom({
    session: { handoff_rev: 0 },
    listening: true,
    activity: { at: agoMs(20000) },
    unanswered: 1,
    oldestUnansweredAt: agoMs(LIVENESS.STALE_MS + 60000),
    nowMs: NOW
  });
  assert.equal(out.state, STATE.WORKING);

  const rail = overlay.createRail({ document: null, now: () => NOW });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  rail.setAgentLiveness(out);
  assert.equal(rail.statusLine().text, "Stored · agent is working, 11m");
  assert.equal(rail.statusLine().loud, false, "a busy agent is not shouted about");
  rail.unmount();
});

test("an agent that has genuinely gone away still reads as gone", () => {
  // The heartbeat stopped, its process is gone, nothing holds the feed open and
  // no command has run in an hour. This is the reading that has to survive every
  // signal added above it.
  const out = agentSessions.livenessFrom({
    session: { handoff_rev: 0 },
    monitor: { pid: 424242, handoff_rev: 0, at: agoMs(3600000) },
    pidAlive: () => false,
    activity: { at: agoMs(3600000) },
    listening: false,
    unanswered: 3,
    oldestUnansweredAt: agoMs(20 * 60000),
    lastReplyAt: agoMs(46 * 60000),
    nowMs: NOW
  });
  assert.equal(out.state, STATE.NO_AGENT);

  const rail = overlay.createRail({ document: null, now: () => NOW });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  rail.setAgentLiveness(out);
  const line = rail.statusLine();
  assert.equal(line.text, "Stored · nobody has picked this up, 20m");
  assert.equal(line.loud, true);
  rail.unmount();
});

test("an armed watcher over an agent that stopped reading is not called healthy", () => {
  // The reviewer had a session in exactly this state: a tail armed, nothing back
  // for 46 minutes. Detecting the watcher must not buy it any calm.
  const out = agentSessions.livenessFrom({
    session: { handoff_rev: 0 },
    listening: true,
    unanswered: 1,
    oldestUnansweredAt: agoMs(46 * 60000),
    lastReplyAt: agoMs(46 * 60000),
    nowMs: NOW
  });
  assert.equal(out.state, STATE.WAITING);

  const rail = overlay.createRail({ document: null, now: () => NOW });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  rail.setAgentLiveness(out);
  assert.equal(rail.statusLine().text, "Stored · nothing back yet, 46m");
  assert.equal(rail.statusLine().loud, true);
  rail.unmount();
});

test("the folder doc's route table documents agent_liveness, so nobody has to read the handler to find it", () => {
  const row = routeRow("replies.poll");
  assert.match(row, /agent_liveness/);
  assert.match(row, /oldest_unanswered_at/);
});
