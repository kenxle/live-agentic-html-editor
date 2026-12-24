// read-when: Changing the forwarder at src/shared/record.js, adding or removing an export of a record module, or when one of these tests fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/contract/field-class.ts"), require("../../src/contract/run-limits.ts"), require("../../src/contract/choice.ts"), require("../../src/contract/item-check.ts"), require("../../src/domain/mint.ts"), require("../../src/domain/page-identity.ts"), require("../../src/domain/stamp-source.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/thread.ts"), require("../../src/domain/page-check.ts"), require("../../src/domain/reply-unread.ts"), require("../../src/domain/accepted-page-texts.ts"), require("../../src/domain/subject.ts"), require("../../src/domain/change-text.ts"), require("../../src/domain/revert.ts"), require("../../src/domain/run-record.ts"), require("../../src/domain/run-check.ts"), require("../../src/domain/proofread.ts"), require("../../src/domain/choice-state.ts"));

const SRC = path.join(__dirname, "../../src");
const MODULES = [
  "contract/record.ts", "contract/field-class.ts", "contract/run-limits.ts", "contract/choice.ts", "contract/item-check.ts",
  "domain/mint.ts", "domain/page-identity.ts", "domain/stamp-source.ts", "domain/item-revisions.ts", "domain/item-status.ts",
  "domain/tool-round.ts", "domain/thread.ts", "domain/page-check.ts", "domain/reply-unread.ts",
  "domain/accepted-page-texts.ts", "domain/subject.ts", "domain/change-text.ts", "domain/revert.ts",
  "domain/run-record.ts", "domain/run-check.ts", "domain/proofread.ts", "domain/choice-state.ts"
];

const NAMES = [
  "ACCEPTED_PAGE_TEXTS_MAX", "BREAK_ADDED_LINE", "BREAK_ADDED_PARAGRAPH", "BREAK_REMOVED", "CHOICE_MARKUP",
  "CHOICE_STATE", "CHOICE_TOKEN", "CHOICE_TOKEN_RULE", "CLASS_DATA", "CLASS_INSTRUCTION", "CLOSED_BY_REVIEWER",
  "FIELD", "FIELD_CLASS", "FILE_ORIGIN", "INSTRUCTION_PATHS", "INTENT_FIELDS", "KIND", "KINDS",
  "LEGACY_PAGE_CHECK_NOTE", "NEW_BLOCKS_MAX", "NEW_BLOCKS_MAX_BYTES", "PAGE_CHECK_NOTES", "PAGE_CHECK_STAMP_NOTE",
  "PLACEMENT", "PLACEMENTS", "REPLY_STAMP_MAX", "REPLY_STATUS", "REPLY_STATUSES", "REVERT_DELETE", "REVERT_EDIT",
  "REVERT_FORMAT", "RUN_FIELDS", "RUN_HISTORY_KEEP", "RUN_RECORD_MAX_BYTES", "RUN_TAKEBACK_LINE",
  "RUN_TAKEBACK_TAG_LINE", "STAMP_SOURCE_EXTENSIONS", "STATE", "STATES", "SUBJECT_SRC_REF", "TOOL_ROUND",
  "USE_FIXES_CHANGE", "acceptPageText", "acceptedPageTexts", "anchorTagOf", "anchorTypeName", "anchorTypeOfTag",
  "anchorView", "answeredPageCheckReopen", "appendNoteOnce", "applySuggestions", "blocksBytes", "buildRunAfter",
  "bumpRev", "changedSpan", "choiceRef", "choiceStateOf", "chronologicalThread", "collapsePageCheckNote",
  "comparisonFields", "comparisonMode", "completedRound", "continueOnto", "continueThread", "displayState",
  "editChangeText", "emptyContext", "emptyRegion", "emptySlideContext", "followUp",
  "formattingChangeText", "handedOverBlocks", "hasRunFields", "hasWords", "historyEntry", "identityOrigin",
  "isChoice", "isChoiceToken", "isClosedByReviewer", "isDraft", "isHandEdit", "isItemState", "isKind",
  "isOutstanding", "isPlacement", "isReady", "isReplayable", "isRevert", "isRunRecord", "isToolRound",
  "isToolRoundName", "isUnansweredReady", "isUnreadReply", "isValidItem", "latestChoiceByGroup", "needsToSeeReply", "newItem",
  "nowIso", "pageCanCarryStamp", "pageCheckReopen", "pageCheckReopenOf", "pageFrom", "pageIdentityKey",
  "pageIdentityKeyFor", "pageKey", "pageKeyFor", "paintQuoteOf", "paragraphAddition", "priorAfters", "randomId",
  "recordBytes", "reopenIssue", "replyStamp", "retainReplies", "revertOf", "reviewerNote", "runChangeText",
  "samePage", "shortPath", "sourceCanCarryStamp", "stampPageCheckReopen", "subjectHtmlOf", "takenBackIds", "threadOf",
  "toolRoundOf", "unseenReplyIds", "validateChoice", "validateItem", "validateRun"
];

test("the old record path carries exactly the record's names", () => {
  assert.deepEqual(Object.keys(record).sort(), [...NAMES].sort());
});

test("no two record modules export one name, and each name is the module's own export", () => {
  const owners = new Map();
  for (const file of MODULES) {
    for (const [name, value] of Object.entries(require(path.join(SRC, file)))) {
      if (owners.has(name)) assert.equal(owners.get(name), value, name + " is exported twice");
      owners.set(name, value);
      assert.equal(record[name], value, name);
    }
  }
  assert.equal(owners.size, NAMES.length);
});

test("the forwarder is a plain object old code and tests can replace a function on", () => {
  const kept = record.newItem;
  const stub = () => null;
  record.newItem = stub;
  try {
    assert.equal(record.newItem, stub);
  } finally {
    record.newItem = kept;
  }
});

test("no record module holds a literal NUL byte, so grep reads it as text", () => {
  for (const file of [...MODULES, "contract/utf8.ts"]) {
    assert.equal(fs.readFileSync(path.join(SRC, file)).indexOf(0), -1, file);
  }
});
