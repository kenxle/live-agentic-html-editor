/*
 * read-when: Changing how the old layer files read the sync TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/review/sync/attention.ts"),
  require("../browser/review-layer/review/sync/requests.ts"),
  require("../browser/review-layer/review/sync/item-events.ts"),
  require("../browser/review-layer/review/sync/refusals.ts"),
  require("../browser/review-layer/review/sync/claim-answer.ts"),
  require("../browser/review-layer/review/sync/connection-words.ts")
);
