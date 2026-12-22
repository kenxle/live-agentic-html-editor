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
const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");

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

function harness() {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  const store = agentSessions.createStore({ dir: dir });
  const session = store.create({ id: "s_route" });
  reviews.create({ id: "r_route", agent_session_id: session.id });
  return {
    dir: dir,
    store: store,
    deps: {
      log: log,
      reviews: reviews,
      agentSessions: store,
      projection: { tickReview: function () { return { wrote: false }; } }
    }
  };
}

function readyEvent(id, item, rev) {
  return protocol.newEvent({
    event: protocol.EVENT.ITEM_READY,
    event_id: id,
    review: "r_route",
    item: item,
    rev: rev
  });
}

function contentEvent(id, item, rev) {
  return protocol.newEvent({
    event: protocol.EVENT.ITEM_CONTENT,
    event_id: id,
    review: "r_route",
    item: item,
    rev: rev
  });
}

test("events.append wakes on ready transitions only, and never on typing", () => {
  const h = harness();
  const append = routes.handlerFor("events.append");

  append({ review: "r_route", body: { events: [contentEvent("ev_1", "c_1", 1), contentEvent("ev_2", "c_1", 1)] } }, h.deps);
  assert.equal(h.store.wake.read("s_route").length, 0, "a burst of typing wakes nobody");

  append({ review: "r_route", body: { events: [readyEvent("ev_3", "c_1", 1)] } }, h.deps);
  const lines = h.store.wake.read("s_route");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].item, "c_1");
  assert.equal(lines[0].review, "r_route");
});

test("reopening an item wakes the agent too: it is a ready transition like any other", () => {
  const h = harness();
  const append = routes.handlerFor("events.append");

  append({ review: "r_route", body: { events: [readyEvent("ev_first", "c_reopen", 1)] } }, h.deps);
  // The reviewer says "this is not done" about an item the agent answered. The
  // projector treats it as ready again, so a host waiting on the feed has to
  // hear about it; before this it waited forever and the item surfaced only in
  // the next drain.
  append({
    review: "r_route",
    body: {
      events: [
        protocol.newEvent({
          event: protocol.EVENT.ITEM_REOPENED,
          event_id: "ev_reopen",
          review: "r_route",
          item: "c_reopen",
          rev: 2
        })
      ]
    }
  }, h.deps);

  const lines = h.store.wake.read("s_route");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((line) => line.rev), [1, 2]);
  assert.deepEqual(lines.map((line) => line.item), ["c_reopen", "c_reopen"]);

  // Same (review, item, rev) again is the same transition: one line, not two.
  append({
    review: "r_route",
    body: {
      events: [
        protocol.newEvent({
          event: protocol.EVENT.ITEM_REOPENED,
          event_id: "ev_reopen_again",
          review: "r_route",
          item: "c_reopen",
          rev: 2
        })
      ]
    }
  }, h.deps);
  assert.equal(h.store.wake.read("s_route").length, 2);
});

test("a replayed ready event appends nothing, because the log already stored it", () => {
  const h = harness();
  const append = routes.handlerFor("events.append");
  const request = { review: "r_route", body: { events: [readyEvent("ev_same", "c_9", 1)] } };

  append(request, h.deps);
  // The library re-posts anything it has not seen acknowledged. Same event_id.
  append(request, h.deps);
  append({ review: "r_route", body: { events: [readyEvent("ev_same", "c_9", 1)] } }, h.deps);

  assert.equal(h.store.wake.read("s_route").length, 1);
});
