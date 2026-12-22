// read-when: Changing how the event log or review creation write into the data directory, or when its tests fail.

// The helper's data directory as reviews.js and log.js use it: owner-only files,
// idempotent events and a torn final line. The path rules themselves are tested
// in test/unit/server/store/state-dir.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const stateDir = require("../../src/service/state_dir.js");
const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");
const protocol = require("../../src/shared/protocol.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-paths-"));
}

test("the data directory and its files are owner-only", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  reviews.create({ id: "review-1", origins: ["http://127.0.0.1:3000"] });

  const modeOf = (target) => fs.statSync(target).mode & 0o777;
  assert.equal(modeOf(path.join(dir, "reviews", "review-1")), 0o700);
  assert.equal(modeOf(stateDir.eventsPath(dir, "review-1")), 0o600);
  assert.equal(modeOf(stateDir.metaPath(dir, "review-1")), 0o600);
  assert.equal(modeOf(stateDir.helperLogPath(dir)), 0o600);
});

test("events are idempotent by event_id, never by (item, rev)", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });

  const draft = (eventId, text) =>
    protocol.newEvent({
      event: protocol.EVENT.ITEM_CONTENT,
      event_id: eventId,
      review: "review-1",
      item: "c_1",
      rev: 1,
      payload: { draft: true, text: text }
    });

  // Two DIFFERENT draft keystroke batches share an item and a rev. Keying
  // idempotence on (item, rev) would drop the second and lose the sentence.
  const first = log.append("review-1", [draft("ev_1", "The qui")]);
  const second = log.append("review-1", [draft("ev_2", "The quick brown")]);
  assert.deepEqual(first.accepted, ["ev_1"]);
  assert.deepEqual(second.accepted, ["ev_2"]);

  // The same event posted twice, which is what every reconnect does.
  const again = log.append("review-1", [draft("ev_2", "The quick brown")]);
  assert.deepEqual(again.accepted, []);
  assert.deepEqual(again.duplicates, ["ev_2"]);
  assert.equal(log.read("review-1").length, 2);

  // seq is the helper's, monotonic, one per stored event.
  assert.deepEqual(log.read("review-1").map((e) => e.seq), [1, 2]);
});

test("a torn final line costs the last line and never the history", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  log.append("review-1", [
    protocol.newEvent({ event: protocol.EVENT.ITEM_CREATED, event_id: "ev_1", review: "review-1" }),
    protocol.newEvent({ event: protocol.EVENT.ITEM_CREATED, event_id: "ev_2", review: "review-1" })
  ]);

  // What a kill -9 in the middle of a write leaves behind.
  const logPath = stateDir.eventsPath(dir, "review-1");
  fs.appendFileSync(logPath, '{"event":"item.created","event_id":"ev_3","re');

  const reopened = logModule.createEventLog({ dir: dir });
  const history = reopened.read("review-1");
  assert.equal(history.length, 2, "the two complete lines are still readable");
  assert.deepEqual(history.map((e) => e.event_id), ["ev_1", "ev_2"]);

  // And the next append does not splice itself onto the wreckage.
  reopened.append("review-1", [
    protocol.newEvent({ event: protocol.EVENT.ITEM_CREATED, event_id: "ev_4", review: "review-1" })
  ]);
  const after = reopened.read("review-1");
  assert.deepEqual(after.map((e) => e.event_id), ["ev_1", "ev_2", "ev_4"]);
  assert.deepEqual(after.map((e) => e.seq), [1, 2, 3]);
});
