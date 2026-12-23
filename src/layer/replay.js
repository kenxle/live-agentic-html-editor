/*
 * read-when: Changing how the old path src/layer/replay.js hands on to the TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/review/replay.ts"),
  require("../browser/review-layer/review/replay-context.ts"),
  require("../browser/review-layer/review/settling.ts"),
  require("../browser/review-layer/review/mutation-gate.ts"),
  require("../browser/review-layer/review/record-compare.ts"),
  require("../browser/review-layer/review/split-region.ts"),
  require("../browser/review-layer/review/conflicts.ts"),
  require("../browser/review-layer/review/conflict-answer.ts"),
  require("../browser/review-layer/review/apply-record.ts"),
  require("../browser/review-layer/review/page-check.ts")
);
