/*
 * read-when: Changing how the old path src/layer/sync.js hands on to the TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/review/sync/sync.ts"),
  require("../browser/review-layer/review/sync/attention.ts"),
  require("../browser/review-layer/review/sync/requests.ts"),
  require("../browser/review-layer/review/sync/item-events.ts"),
  require("../browser/review-layer/review/sync/refusals.ts"),
  require("../browser/review-layer/review/sync/claim-answer.ts"),
  require("../browser/review-layer/review/sync/connection-words.ts"),
  require("../browser/review-layer/review/sync/post-plan.ts"),
  require("../browser/review-layer/review/sync/poster.ts"),
  require("../browser/review-layer/review/sync/connection-judge.ts"),
  require("../browser/review-layer/review/sync/connection.ts"),
  require("../browser/review-layer/review/sync/storage-status.ts"),
  require("../browser/review-layer/review/sync/reply-poll.ts"),
  require("../browser/review-layer/review/sync/held-records.ts"),
  require("../browser/review-layer/review/sync/window-hold.ts"),
  require("../browser/review-layer/review/sync/page-leaving.ts"),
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
