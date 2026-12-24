// read-when: Changing which agent session owns a review, or when its test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const reviewsModule = require("../../src/server/store/reviews.ts");
const logModule = require("../../src/server/store/event-log.ts");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-agent-sessions-"));
}

test("review ownership is immutable", () => {
  const dir = tempDir();
  const target = path.join(dir, "same.html");
  const log = logModule.createEventLog({ dir });
  const reviews = reviewsModule.createReviews({ dir, log });
  reviews.create({ id: "r_one", target_path: target, agent_session_id: "s_one" });
  assert.throws(
    () => reviews.create({ id: "r_one", agent_session_id: "s_two" }),
    /belongs to agent session s_one/
  );
});
