// read-when: Changing a forwarder of the lifecycle, merge, regions, uniqueness or review format modules, or when one of these tests fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const EXPORTS = {
  lifecycle: ["ACTOR", "applyReply", "assertTransition", "canClose", "canDelete", "canTransition", "closeItem", "replyApplies", "undoTakesBack"],
  merge: ["CONTENT_FIELDS", "REASON", "mergeItem", "mergeLists"],
  regions: ["LABEL_MAX", "labelFor", "lostFromMint", "pinLabel"],
  uniqueness: ["MATCH", "REASON", "REASON_FAILURE_CODE", "contextMatches", "selectUnique"],
  review_format: [
    "AFTER_HISTORY_MAX", "BEFORE_MAX", "CONTEXT_MAX", "DATA_FIELDS", "FILE_NAMES", "INTENT_FIELDS", "LINKED_PAGE_PREFIX",
    "PROJECTED", "PROJECTED_FIELD_CLASS", "PROOFREAD_MIN_WORDS", "REPLY_FILES_MAX", "REPLY_TEXT_MAX", "SCHEMA",
    "TEMP_SUFFIX", "TRUNCATION_MARKER", "boundData", "boundFiles", "boundHistory", "countItems", "isLinkedPage",
    "knownHint", "movedHint", "pageGroups", "pageSourceFor", "projectItem", "projectReview", "renderText", "requireReview",
    "slideContext", "stringifyReview", "truncationMarker"
  ]
};

test("each old path is a plain writable object with exactly the new modules' names", () => {
  for (const [name, names] of Object.entries(EXPORTS)) {
    const old = require("../../src/shared/" + name + ".js");
    assert.deepEqual(Object.keys(old).sort(), [...names].sort(), name);
    const kept = old[names[0]];
    old[names[0]] = "replaced";
    assert.equal(old[names[0]], "replaced", name);
    old[names[0]] = kept;
  }
  assert.equal(typeof require("../../src/shared/record_fixtures.js").createFixtures, "function");
});
