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
const syncModule = require("../../src/layer/sync.js");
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

// ---------------------------------------------------------------------------
// Through the wire
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// One line, in a reviewer's words, that ages on its own clock
// ---------------------------------------------------------------------------

test("the quiet indicator answers one question: is the chain intact", () => {
  // The two moments a reviewer actually looks at this: when they start, and when
  // they come back from a break. Both are "will my comments reach the agent?".
  const clock = Date.parse("2026-08-23T09:00:00.000Z");
  const rail = overlay.createRail({ document: null, now: () => clock });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);

  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, listening: true, last_reply_at: null });
  assert.equal(rail.statusLine().text, "Stored · agent listening");
  assert.equal(rail.statusLine().loud, false, "a working chain is never loud");

  // Something died while they were away. Still not an alarm (nothing is
  // waiting), but it is the thing they came back to check.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, listening: false, last_reply_at: null });
  assert.equal(rail.statusLine().text, "Stored · no agent listening");
  assert.equal(rail.statusLine().loud, false);

  // A machine that cannot be asked says nothing rather than guessing either way.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, listening: null, last_reply_at: null });
  assert.equal(rail.statusLine().text, "Stored");
  rail.unmount();
});

test("the hover text carries everything the tool knows about the connection", () => {
  const clock = Date.parse("2026-08-23T09:00:00.000Z");
  const rail = overlay.createRail({ document: null, now: () => clock });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  rail.setAgentLiveness({
    state: STATE.WAITING,
    unanswered: 1,
    listening: true,
    oldest_unanswered_at: new Date(clock - 45000).toISOString(),
    last_reply_at: new Date(clock - 240000).toISOString()
  });

  const title = rail.statusLine().title;
  assert.match(title, /helper is answering this page/);
  assert.match(title, /An agent has this review open\./);
  assert.match(title, /last replied 4m ago\./);
  assert.match(title, /waiting 45s\./);
  assert.match(title, /stored in this browser and in the helper's log on disk/);
  assert.match(title, /get your own copy/, "the menu is pointed to where the detail is read");

  // Nothing known, nothing claimed.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, listening: null, last_reply_at: null });
  const bare = rail.statusLine().title;
  assert.match(bare, /Lahe cannot tell whether an agent has this review open\./);
  assert.match(bare, /has not replied on this review yet/);
  assert.equal(/get your own copy/.test(bare), false, "the pointer to the menu belongs to the moment it is needed");

  // A helper that is not answering says so first, and says nothing about agents:
  // nothing has reached one.
  rail.setStatusLine(overlay.STATUS.KEPT_LOCALLY);
  const down = rail.statusLine().title;
  assert.match(down, /helper is not answering right now/);
  assert.equal(/agent/i.test(down.replace(/hand to an agent/, "")), false, "no claim about agents while it is down");
  rail.unmount();
});

test("one line, and it never contradicts itself", () => {
  // THE BUG, as the reviewer met it. A reply arrives, the status line latches to
  // "Stored · agent reading" off a list that only ever grew, and it keeps saying
  // that for the rest of the session while a second line underneath reads "No
  // agent watching · oldest item 6m" (Ken, live, 2026-08-23).
  const clock = Date.parse("2026-08-23T09:00:00.000Z");
  const rail = overlay.createRail({ document: null, now: () => clock });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  rail.setAgentLiveness({
    state: STATE.WAITING,
    unanswered: 1,
    oldest_unanswered_at: new Date(clock - 360000).toISOString(),
    last_reply_at: new Date(clock - 900000).toISOString(),
    listening: true
  });

  const line = rail.statusLine();
  assert.equal(line.text, "Stored · nothing back yet, 6m");
  assert.equal(overlay.STATUS.AGENT_CONNECTED, undefined, "there is no agent status to latch to");
  assert.equal(overlay.STATUS_SHORT.agent_connected, undefined);
  rail.unmount();
});

test("work that is not stored yet says nothing about agents", () => {
  const clock = Date.parse("2026-08-23T09:00:00.000Z");
  const rail = overlay.createRail({ document: null, now: () => clock });
  rail.mount();
  rail.setAgentLiveness({
    state: STATE.NO_AGENT,
    unanswered: 1,
    oldest_unanswered_at: new Date(clock - 600000).toISOString(),
    listening: false
  });
  rail.setStatusLine(overlay.STATUS.KEPT_LOCALLY);
  // Nothing has reached a helper, so nothing has reached an agent. Saying an
  // agent is missing would be blaming the wrong thing.
  assert.equal(rail.statusLine().text, "Kept in this browser");
  assert.equal(rail.statusLine().agentState, null);
  rail.unmount();
});

test("the line stays quiet for the first two minutes, then says how long", () => {
  const clock = Date.parse("2026-08-23T09:00:00.000Z");
  const rail = overlay.createRail({ document: null, now: () => clock });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  const waitingSince = (ms) => new Date(clock - ms).toISOString();

  // An agent that has had a comment for forty seconds is reading it, and the
  // reviewer has just pressed submit. A stopwatch started in front of them there
  // is noise on every single comment.
  rail.setAgentLiveness({ state: STATE.WAITING, unanswered: 1, oldest_unanswered_at: waitingSince(10000) });
  assert.equal(rail.statusLine().text, "Stored");

  rail.setAgentLiveness({
    state: STATE.WAITING,
    unanswered: 1,
    oldest_unanswered_at: waitingSince(LIVENESS.QUIET_MS + 1000)
  });
  assert.equal(rail.statusLine().text, "Stored · nothing back yet, 31s");
  assert.equal(rail.statusLine().loud, false, "half a minute is information, not an alarm");

  // The agent is demonstrably mid-task, so the wait is explained rather than
  // shouted about.
  rail.setAgentLiveness({
    state: STATE.WORKING,
    unanswered: 1,
    oldest_unanswered_at: waitingSince(300000),
    activity_at: waitingSince(20000)
  });
  assert.equal(rail.statusLine().text, "Stored · agent is working, 5m");
  assert.equal(rail.statusLine().loud, false);

  // Past ten minutes with nothing happening, the line is loud.
  rail.setAgentLiveness({
    state: STATE.WAITING,
    unanswered: 1,
    oldest_unanswered_at: waitingSince(LIVENESS.STALE_MS + 1000)
  });
  assert.equal(rail.statusLine().text, "Stored · nothing back yet, 10m");
  assert.equal(rail.statusLine().loud, true);

  // No agent listening says the wait as soon as the line speaks, but it does
  // not shout for the first couple of minutes: an agent thinking through a hard
  // comment leaves no footprint, and the machine cannot tell that apart from an
  // empty chair.
  rail.setAgentLiveness({
    state: STATE.NO_AGENT,
    unanswered: 1,
    oldest_unanswered_at: waitingSince(LIVENESS.QUIET_MS + 1000),
    listening: false
  });
  assert.equal(rail.statusLine().text, "Stored · nobody has picked this up, 31s");
  assert.equal(rail.statusLine().loud, false, "half a minute may just be a long thought");

  rail.setAgentLiveness({
    state: STATE.NO_AGENT,
    unanswered: 1,
    oldest_unanswered_at: waitingSince(LIVENESS.NO_AGENT_LOUD_MS + 1000),
    listening: false
  });
  assert.equal(rail.statusLine().loud, true, "past two minutes, waiting longer will not help");

  // And an answered review goes silent again, whatever else is true.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, oldest_unanswered_at: null });
  assert.equal(rail.statusLine().text, "Stored");
  rail.unmount();
});

test("the line ages on its own clock, with the helper saying nothing new", () => {
  let clock = Date.parse("2026-08-23T09:00:00.000Z");
  const intervals = [];
  const rail = overlay.createRail({
    document: null,
    now: () => clock,
    timers: {
      setInterval: (fn, ms) => {
        const handle = { fn: fn, ms: ms, cleared: false };
        intervals.push(handle);
        return handle;
      },
      clearInterval: (handle) => {
        if (handle) handle.cleared = true;
      }
    }
  });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);

  // Nothing waiting: no clock on the line, no timer, nothing said.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, oldest_unanswered_at: null });
  assert.equal(intervals.length, 0);
  assert.equal(rail.statusLine().text, "Stored");

  const oldest = new Date(clock - 10000).toISOString();
  rail.setAgentLiveness({ state: STATE.WAITING, unanswered: 1, oldest_unanswered_at: oldest });
  // Under half a minute the line has nothing to say YET, and that is exactly why
  // the timer has to be running: the moment it crosses thirty seconds has to
  // arrive on the rail's own clock.
  assert.equal(rail.statusLine().text, "Stored");
  assert.equal(intervals.length, 1, "a wait that has not spoken yet still needs a tick");
  assert.equal(intervals[0].ms, 30000);

  // The helper says nothing new for ten minutes.
  clock += 10 * 60000;
  assert.equal(rail.statusLine().text, "Stored · nothing back yet, 10m");
  assert.equal(rail.statusLine().loud, true, "it went loud without being told anything");

  // Everything answered: the clock leaves the line and the timer goes with it.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0, oldest_unanswered_at: null });
  assert.equal(rail.statusLine().text, "Stored");
  assert.equal(intervals[0].cleared, true, "a line with no wait on it holds no timer");

  rail.setAgentLiveness({ state: STATE.WAITING, unanswered: 1, oldest_unanswered_at: oldest });
  assert.equal(intervals.length, 2);
  rail.unmount();
  assert.equal(intervals[1].cleared, true, "an unmounted rail leaves no interval behind");
});

test("a state the rail has never heard of says nothing rather than inventing a sentence", () => {
  const rail = overlay.createRail({ document: null });
  rail.mount();
  rail.setStatusLine(overlay.STATUS.STORED);
  assert.equal(rail.setAgentLiveness({ state: "hibernating", unanswered: 4 }) !== null, true);
  assert.equal(rail.agentLine(), null);
  assert.equal(rail.statusLine().text, "Stored");
  // And the state the protocol does define as quiet is quiet for the same reason
  // a reviewer would want: nothing is waiting and nothing was ever said.
  rail.setAgentLiveness({ state: STATE.NONE, unanswered: 0 });
  assert.equal(rail.agentLine(), null);
  rail.unmount();
});

test("the folder doc's route table documents agent_liveness, so nobody has to read the handler to find it", () => {
  const row = routeRow("replies.poll");
  assert.match(row, /agent_liveness/);
  assert.match(row, /oldest_unanswered_at/);
});
