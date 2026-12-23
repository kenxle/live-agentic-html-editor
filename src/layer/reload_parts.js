/*
 * read-when: Changing how the old layer files read the page-reload TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/review/reload/tab-memory.ts"),
  require("../browser/review-layer/review/reload/block-scan.ts"),
  require("../browser/review-layer/review/reload/changed-blocks.ts"),
  require("../browser/review-layer/review/reload/reading-place.ts"),
  require("../browser/review-layer/review/reload/steady-page.ts"),
  require("../browser/review-layer/review/reload/rail-marker.ts"),
  require("../browser/review-layer/review/reload/page-version.ts"),
  require("../browser/review-layer/review/reload/page-reloader.ts"),
  require("../browser/review-layer/review/reload/owed-scan.ts")
);
