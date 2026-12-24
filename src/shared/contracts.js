/*
 * read-when: Importing the shared kernel's modules from Node code through one path.
 */

// One import point for the shared kernel.
//
// Owner: 0A-kernel. Node-side convenience only: it re-exports the modules that
// carry the actual contracts, so service and CLI code can write
//
//   const { record, lifecycle, normalize } = require("../shared/contracts.js");
//
// The layer does NOT use this file. In the browser every module registers
// itself on the global namespace during concatenation, and this barrel is not
// in the bundle. See src/shared/manifest.js.
//
// Nothing is DEFINED here. If a shape or a constant lives in this file, it has
// two homes and one of them is wrong.
//
// cli_contract.js is deliberately absent: the blocking next-and-ack exit-code
// contract is the dead send model, and it is on the Phase 4B cleanup batch.

"use strict";

module.exports = {
  markers: require("../contract/markers.ts"),
  normalize: Object.assign({}, require("../domain/text.ts"), require("../domain/html-syntax.ts"), require("../domain/formatting.ts"), require("../domain/clean-markup.ts"), require("../domain/embedded-value.ts"), require("../domain/block-text.ts"), require("../domain/comparison.ts"), require("../domain/run-blocks.ts"), require("../domain/run-match.ts")),
  failures: require("../contract/failures.ts"),
  record: Object.assign({}, require("../contract/record.ts"), require("../contract/field-class.ts"), require("../contract/run-limits.ts"), require("../contract/choice.ts"), require("../contract/item-check.ts"), require("../domain/mint.ts"), require("../domain/page-identity.ts"), require("../domain/stamp-source.ts"), require("../domain/item-revisions.ts"), require("../domain/item-status.ts"), require("../domain/tool-round.ts"), require("../domain/thread.ts"), require("../domain/page-check.ts"), require("../domain/reply-unread.ts"), require("../domain/accepted-page-texts.ts"), require("../domain/subject.ts"), require("../domain/change-text.ts"), require("../domain/revert.ts"), require("../domain/run-record.ts"), require("../domain/run-check.ts"), require("../domain/proofread.ts"), require("../domain/choice-state.ts")),
  lifecycle: require("../domain/lifecycle.ts"),
  merge: require("../browser/review-layer/storage/merge.ts"),
  regions: require("../browser/review-layer/anchoring/regions.ts"),
  uniqueness: require("../browser/review-layer/anchoring/uniqueness.ts"),
  gestures: require("../domain/gestures.ts"),
  epoch: require("../browser/review-layer/editing/write-epoch.ts"),
  elapsed: require("../domain/elapsed.ts"),
  protocol: Object.assign({}, require("../contract/json-object.ts"), require("../contract/safe-id.ts"), require("../contract/service-contract.ts"), require("../contract/helper-address.ts"), require("../contract/review-write.ts"), require("../contract/site-addresses.ts"), require("../contract/headers.ts"), require("../contract/routes.ts"), require("../contract/request-checks.ts"), require("../contract/error-body.ts"), require("../contract/events.ts"), require("../contract/flush.ts"), require("../contract/replies.ts"), require("../contract/script-tag.ts"), require("../contract/agent-commands.ts"), require("../contract/agent-liveness.ts"), require("../contract/library.ts")),
  review_format: Object.assign({}, require("../domain/review-json.ts"), require("../domain/review-text.ts"), require("../domain/review-bounds.ts"), require("../domain/review-pages.ts")),
  record_fixtures: require("../../test/support/data/record-fixtures.ts"),
  manifest: require("./manifest.js")
};
