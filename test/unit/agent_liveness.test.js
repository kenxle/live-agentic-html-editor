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
const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");
const projectionModule = require("../../src/service/projection.js");
const record = require("../../src/shared/record.js");
const syncModule = require("../../src/layer/sync.js");
const overlay = require("../../src/layer/overlay.js");

const watchersModule = require("../../src/service/watchers.js");

const NOW = Date.parse("2026-08-18T12:00:00.000Z");
const LIVENESS = protocol.AGENT_LIVENESS;
const STATE = protocol.AGENT_LIVENESS.STATE;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-liveness-"));
}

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

/** A watcher probe that always gives the same answer, and spawns nothing. */
function probeSaying(answer) {
  return watchersModule.createWatchers({
    probe: () => Promise.resolve({ listening: answer, supported: answer !== null })
  });
}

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

test("replies.poll answers with how long it has been, not with a claim", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir, watchers: probeSaying(false) });
  store.create({ id: "s_wire" });
  reviews.create({ id: "r_wire", agent_session_id: "s_wire" });

  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "the reviewer's own words",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/p.html",
    page_title: "Page",
    page_seq: 1
  });
  log.append("r_wire", [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "ev_ready",
      review: "r_wire",
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_title: item[record.FIELD.PAGE_TITLE],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: false, record: item }
    })
  ]);

  const deps = { log: log, reviews: reviews, agentSessions: store, projection: projectionModule };
  const poll = routes.handlerFor("replies.poll");
  const liveness = poll({ review: "r_wire", query: { since: 0 } }, deps).body.agent_liveness;

  assert.ok(liveness, "the rail gets ground truth, not the agent's claim");
  assert.equal(liveness.unanswered, 1);
  assert.ok(liveness.oldest_unanswered_at, "the rail can say how long the item has waited");
  assert.equal(liveness.last_reply_at, null, "nothing has come back yet");
  assert.equal(liveness.state, STATE.WAITING);
  assert.deepEqual(Object.keys(liveness).sort(), [
    "activity_at",
    "last_reply_at",
    "listening",
    "monitor_at",
    "oldest_unanswered_at",
    "oldest_unanswered_item",
    "session_id",
    "session_name",
    "session_name_from_page",
    "state",
    "state_dir_flag_needed",
    "unanswered"
  ]);
  assert.equal(liveness.oldest_unanswered_item, item[record.FIELD.ID], "the notice is keyed on this item");
  assert.equal(Object.prototype.hasOwnProperty.call(liveness, "presence"), false, "presence is the Library's, never on the rail's payload");
  assert.equal(liveness.session_id, "s_wire");

  // The agent answers. The line now reports the answer rather than the wait, and
  // the timestamp is the folded reply's own, not something the page guessed.
  const folded = protocol.newEvent({
    event: protocol.EVENT.REPLY_FOLDED,
    event_id: "ev_reply",
    review: "r_wire",
    item: item[record.FIELD.ID],
    rev: item[record.FIELD.REV],
    payload: {
      accepted: true,
      state: record.STATE.HANDLED,
      reply: { status: "handled", agent: "claude", reason: null, text: null, files: [] }
    }
  });
  log.append("r_wire", [folded]);
  const after = poll({ review: "r_wire", query: { since: 0 } }, deps).body.agent_liveness;
  assert.equal(after.unanswered, 0);
  assert.equal(
    after.last_reply_at,
    folded[protocol.EVENT_FIELD.TS],
    "when the reply landed is still reported, off the reply the helper folded"
  );
  // ...and the state goes quiet, because nothing is waiting any more. An
  // answered review is the healthy case and the rail says nothing about it.
  assert.equal(after.state, STATE.NONE);
});

test("a reopened item is as old as its last transition, not as old as the comment", () => {
  const dir = tempDir();
  // The helper's clock sits behind the backdated record below, so the reopen
  // is not read as arriving after it was made. (An event that arrives later
  // than the reviewer's change waits from its arrival instead; see
  // held_release_clock.test.js.)
  const log = logModule.createEventLog({ dir: dir, now: () => Date.now() - 120 * 1000 });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_old" });
  reviews.create({ id: "r_old", agent_session_id: "s_old" });

  const wroteAt = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  const reopenedAt = new Date(Date.now() - 60 * 1000).toISOString();
  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "still not right",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/p.html",
    page_title: "Page",
    page_seq: 1
  });
  item[record.FIELD.CREATED_AT] = wroteAt;
  item[record.FIELD.UPDATED_AT] = reopenedAt;

  log.append("r_old", [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "ev_old",
      review: "r_old",
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_title: item[record.FIELD.PAGE_TITLE],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: false, record: item }
    }),
    protocol.newEvent({
      event: protocol.EVENT.ITEM_REOPENED,
      event_id: "ev_reopened",
      review: "r_old",
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV]
    })
  ]);

  const poll = routes.handlerFor("replies.poll");
  const liveness = poll(
    { review: "r_old", query: { since: 0 } },
    { log: log, reviews: reviews, agentSessions: store, projection: projectionModule }
  ).body.agent_liveness;

  assert.equal(liveness.unanswered, 1);
  // The rail says "oldest item 1m", not "oldest item 4h". The comment is four
  // hours old; the WORK is a minute old, and the age is what tells a reviewer
  // whether an agent is late.
  assert.equal(liveness.oldest_unanswered_at, reopenedAt);
});

test("the unanswered count is computed once per log position, not once per poll", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_cache" });
  reviews.create({ id: "r_cache", agent_session_id: "s_cache" });

  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "one thing",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/p.html",
    page_title: "Page",
    page_seq: 1
  });
  const readyEvent = protocol.newEvent({
    event: protocol.EVENT.ITEM_READY,
    event_id: "ev_cache",
    review: "r_cache",
    item: item[record.FIELD.ID],
    rev: item[record.FIELD.REV],
    page_path: item[record.FIELD.PAGE_PATH],
    page_title: item[record.FIELD.PAGE_TITLE],
    page_seq: item[record.FIELD.PAGE_SEQ],
    payload: { draft: false, record: item }
  });
  log.append("r_cache", [readyEvent]);

  // The poll runs about once a second per open page. Counting three items used
  // to mean re-reading the whole event log and re-projecting it every time.
  let reads = 0;
  const countingLog = Object.assign({}, log, {
    read: function (id) {
      reads += 1;
      return log.read(id);
    }
  });
  const deps = { log: countingLog, reviews: reviews, agentSessions: store, projection: projectionModule };
  const poll = routes.handlerFor("replies.poll");

  assert.equal(poll({ review: "r_cache", query: { since: 0 } }, deps).body.agent_liveness.unanswered, 1);
  const afterFirst = reads;
  assert.equal(poll({ review: "r_cache", query: { since: 0 } }, deps).body.agent_liveness.unanswered, 1);
  assert.equal(poll({ review: "r_cache", query: { since: 0 } }, deps).body.agent_liveness.unanswered, 1);
  assert.equal(reads, afterFirst, "an unchanged log is not re-read to answer the same question");

  // A projection is a pure function of the log, so the log's seq is the whole
  // cache key: a new event moves it and the answer is computed again.
  const second = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "another thing",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/p.html",
    page_title: "Page",
    page_seq: 1
  });
  log.append("r_cache", [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "ev_cache_2",
      review: "r_cache",
      item: second[record.FIELD.ID],
      rev: second[record.FIELD.REV],
      page_path: second[record.FIELD.PAGE_PATH],
      page_title: second[record.FIELD.PAGE_TITLE],
      page_seq: second[record.FIELD.PAGE_SEQ],
      payload: { draft: false, record: second }
    })
  ]);
  assert.equal(poll({ review: "r_cache", query: { since: 0 } }, deps).body.agent_liveness.unanswered, 2);
});

test("the clock never starts on a draft the reviewer is still typing", () => {
  // A draft is waiting on nobody. Agents cannot see drafts anywhere else in this
  // design, and the wait clock does not see them either: the helper counts with
  // record.isUnansweredReady, which is READY and unanswered.
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir, watchers: probeSaying(false) });
  store.create({ id: "s_draft" });
  reviews.create({ id: "r_draft", agent_session_id: "s_draft" });

  const draft = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.DRAFT,
    note: "half a thought, still being typed",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/p.html",
    page_title: "Page",
    page_seq: 1
  });
  log.append("r_draft", [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_CREATED,
      event_id: "ev_draft",
      review: "r_draft",
      item: draft[record.FIELD.ID],
      rev: draft[record.FIELD.REV],
      page_path: draft[record.FIELD.PAGE_PATH],
      page_title: draft[record.FIELD.PAGE_TITLE],
      page_seq: draft[record.FIELD.PAGE_SEQ],
      payload: { draft: true, record: draft }
    })
  ]);

  const liveness = routes.handlerFor("replies.poll")(
    { review: "r_draft", query: { since: 0 } },
    { log: log, reviews: reviews, agentSessions: store, projection: projectionModule }
  ).body.agent_liveness;
  assert.equal(liveness.unanswered, 0);
  assert.equal(liveness.oldest_unanswered_at, null);
  assert.equal(liveness.state, STATE.NONE, "nobody is late for something nobody was given");
});

test("the folder doc's route table documents agent_liveness, so nobody has to read the handler to find it", () => {
  const row = routeRow("replies.poll");
  assert.match(row, /agent_liveness/);
  assert.match(row, /oldest_unanswered_at/);
});

test("a review with no agent session is told the truth, and never accused of nobody", () => {
  // A review reached some other way has no session for an agent to be missing
  // from, so "no agent listening" would be an alarm about nobody. The wait is
  // still the wait, and it is still reported.
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir, watchers: probeSaying(false) });
  reviews.create({ id: "r_legacy" });

  const poll = routes.handlerFor("replies.poll");
  const answer = poll(
    { review: "r_legacy", query: { since: 0 } },
    { log: log, reviews: reviews, agentSessions: store, projection: projectionModule }
  );
  assert.equal(answer.body.agent_liveness.state, STATE.NONE);
  assert.equal(answer.body.agent_liveness.listening, null);
});
