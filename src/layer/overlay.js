/*
 * read-when: Changing how the old layer files and Node tests reach the rail.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/rail/rail.ts"),
  require("../browser/review-layer/rail/rail-names.ts"),
  require("../browser/review-layer/rail/status-words.ts"),
  require("../browser/review-layer/rail/card-words.ts"),
  require("../browser/review-layer/rail/run-summary.ts"),
  require("../browser/review-layer/rail/choice-answer.ts"),
  require("../browser/review-layer/rail/time-words.ts"),
  require("../browser/review-layer/rail/card-place.ts"),
  require("../browser/review-layer/rail/turn.ts"),
  require("../browser/review-layer/rail/head-words.ts"),
  require("../browser/review-layer/rail/icons.ts"),
  require("../browser/review-layer/rail/end-review-words.ts"),
  require("../browser/review-layer/rail/rail-width.ts"),
  require("../browser/review-layer/rail/toast-swipe.ts"),
  require("../browser/review-layer/rail/pane-search.ts"),
  require("../browser/review-layer/rail/send-button.ts"),
  require("../browser/review-layer/rail/locked-controls.ts")
);
