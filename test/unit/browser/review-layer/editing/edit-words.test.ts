/*
 * read-when: Changing a word the editor shows, or when its test fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import * as words from "../../../../../src/browser/review-layer/editing/edit-words.ts";
import { TABLE } from "../../../../../src/domain/gesture-hints.ts";
import { GESTURE } from "../../../../../src/domain/gestures.ts";

test("the bar says Editing for every edit", () => {
  assert.equal(words.LABEL_EDITING, "Editing");
});

test("the words of the editor, to the letter", () => {
  assert.equal(words.HINT_FINISH, "Cmd-Enter or Esc to finish");
  assert.equal(words.HINT_EDIT_STATE, "Click + Write here to add text. Esc to finish.");
  assert.equal(words.INSERT_LINE_LABEL, "+ Write here");
  assert.equal(words.DELETE_BLOCK_LABEL, "Delete block");
  assert.equal(words.DELETE_ITEM_LABEL, "Delete item");
  assert.equal(words.PLACEHOLDER, "Start writing");
  assert.equal(words.CEILING_WARN, "This edit is getting long. Press Esc to send it. Once the agent places it, you can keep writing.");
  assert.equal(words.CEILING_FULL, "This edit is full. Press Esc to send it. Once the agent places it, you can keep writing.");
  assert.equal(words.WRITING_AT_START, "Writing at the start of the page");
  assert.equal(words.SENT, "Sent to the agent");
  assert.equal(words.writingAfter("Most weeks look busy from the"), "Writing after: Most weeks look busy from the");
});

test("the edit-state hint is the gesture table's own line, not a second spelling", () => {
  const row = TABLE.find((one) => one.gesture === GESTURE.ENTER_EDIT_STATE);
  assert.equal(row?.hint, words.HINT_EDIT_STATE);
});
