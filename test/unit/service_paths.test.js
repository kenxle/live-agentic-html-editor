// read-when: Changing how the event log or review creation write into the data directory, or when its tests fail.

// The helper's data directory as reviews.js and log.js use it: owner-only files.
// The path rules themselves are tested in test/unit/server/store/state-dir.test.ts,
// and the log's own rules in test/unit/server/store/event-log.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const stateDir = require("../../src/server/store/state-dir.ts");
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");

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
