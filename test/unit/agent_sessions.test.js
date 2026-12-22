// read-when: Changing which agent session owns a review, or when its test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const reviewsModule = require("../../src/service/reviews.js");
const logModule = require("../../src/service/log.js");
const reviewCommand = require("../../src/cli/commands/review.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-agent-sessions-"));
}

test("review ownership is immutable and ambiguous target re-entry fails loud", () => {
  const dir = tempDir();
  const target = path.join(dir, "same.html");
  const log = logModule.createEventLog({ dir });
  const reviews = reviewsModule.createReviews({ dir, log });
  reviews.create({ id: "r_one", target_path: target, agent_session_id: "s_one" });
  assert.throws(
    () => reviews.create({ id: "r_one", agent_session_id: "s_two" }),
    /belongs to agent session s_one/
  );
  reviews.create({ id: "r_two", target_path: target, agent_session_id: "s_two" });
  assert.throws(() => reviewCommand.inferSession(dir, target), /more than one agent session/);
});
