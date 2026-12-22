/*
 * read-when: Changing how the old path src/layer/highlight.js hands on to the TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/protection/highlight.ts"),
  require("../browser/review-layer/protection/highlight-names.ts"),
  require("../browser/review-layer/protection/surface-names.ts"),
  require("../browser/review-layer/protection/whole-paint.ts"),
  require("../browser/review-layer/protection/passing-marks.ts"),
  require("../browser/review-layer/protection/typing-fence.ts"),
  require("../browser/review-layer/rail/send-button.ts"),
  require("../browser/review-layer/rail/locked-controls.ts")
);
