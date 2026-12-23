/*
 * read-when: Changing how the old path src/layer/comments.js hands on to the TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/review/comments.ts"),
  require("../browser/review-layer/review/comment-target.ts"),
  require("../browser/review-layer/review/selection-pill.ts"),
  require("../browser/review-layer/review/pill-offer.ts")
);
