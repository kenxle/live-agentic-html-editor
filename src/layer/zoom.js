/*
 * read-when: Changing how the old layer files and Node tests reach the zoom viewer.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/rail/zoom.ts"),
  require("../browser/review-layer/rail/zoom-rules.ts")
);
