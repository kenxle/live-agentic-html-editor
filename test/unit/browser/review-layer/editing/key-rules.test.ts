/*
 * read-when: Changing what a key, a paste or an input method does in an open edit, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  allowedTypes,
  decideInput,
  enterFor,
  growsEdit,
  isInputMethodKey,
  plainPieces,
  tailTagFor
} from "../../../../../src/browser/review-layer/editing/key-rules.ts";
import type { EnterFacts, InputDecision, InputFacts } from "../../../../../src/browser/review-layer/editing/key-rules.ts";

const IN_THE_MIDDLE: Omit<InputFacts, "inputType"> = {
  isComposing: false,
  isInSession: true,
  isShiftEnter: false,
  spansUnits: false,
  isCollapsed: true,
  atUnitStart: false,
  atUnitEnd: false,
  isFirstUnit: false,
  isLastUnit: false
};
const SELECTED = { isCollapsed: false };
const OVER_UNITS = { isCollapsed: false, spansUnits: true };

function decided(inputType: string, facts: Partial<InputFacts> = {}): InputDecision {
  return decideInput({ ...IN_THE_MIDDLE, inputType, ...facts });
}

const BACKWARD = ["deleteContentBackward", "deleteWordBackward", "deleteSoftLineBackward", "deleteHardLineBackward"];
const FORWARD = ["deleteContentForward", "deleteWordForward", "deleteSoftLineForward", "deleteHardLineForward"];
const PLAIN = ["insertFromPaste", "insertFromDrop", "insertFromPasteAsQuotation", "insertFromYank"];

test("a word an input method is writing is the browser's, wherever it is", () => {
  for (const type of ["insertText", "deleteContentBackward", "insertParagraph", "insertFromComposition"]) {
    assert.deepEqual(decided(type, { isComposing: true, isInSession: false }), { kind: "browser" });
  }
  assert.deepEqual(decided("insertCompositionText", { isInSession: false }), { kind: "browser" });
});

test("whatever reaches outside the edit is refused", () => {
  for (const type of ["insertText", "insertParagraph", "historyUndo", "formatBold", "deleteByCut", "insertLink", "", ...PLAIN, ...BACKWARD, ...FORWARD]) {
    assert.deepEqual(decided(type, { isInSession: false }), { kind: "refuse" }, type);
  }
});

test("undo and redo are the edit's own", () => {
  assert.deepEqual(decided("historyUndo"), { kind: "history", step: "undo" });
  assert.deepEqual(decided("historyRedo"), { kind: "history", step: "redo" });
});

test("Enter is written by Lahe, and Shift-Enter is a line in every spelling an engine has", () => {
  assert.deepEqual(decided("insertParagraph"), { kind: "enter", isLine: false });
  assert.deepEqual(decided("insertParagraph", { isShiftEnter: true }), { kind: "enter", isLine: true });
  assert.deepEqual(decided("insertLineBreak"), { kind: "enter", isLine: true });
  assert.deepEqual(decided("insertParagraph", OVER_UNITS), { kind: "enter", isLine: false });
});

test("a delete inside a unit is the browser's", () => {
  for (const type of [...BACKWARD, ...FORWARD, "deleteByCut", "deleteContent", "deleteEntireSoftLine"]) {
    assert.deepEqual(decided(type), { kind: "typing" }, type);
    assert.deepEqual(decided(type, { ...SELECTED, atUnitStart: true, atUnitEnd: true }), { kind: "typing" }, type);
  }
});

test("a delete backward at a unit's start joins it to the one before, by letter, word or line", () => {
  for (const type of BACKWARD) {
    assert.deepEqual(decided(type, { atUnitStart: true }), { kind: "merge", with: "previous" }, type);
    assert.deepEqual(decided(type, { atUnitStart: true, isFirstUnit: true }), { kind: "refuse" }, type);
    assert.deepEqual(decided(type, { atUnitEnd: true }), { kind: "typing" }, type);
  }
});

test("a delete forward at a unit's end joins the next one, by letter, word or line", () => {
  for (const type of FORWARD) {
    assert.deepEqual(decided(type, { atUnitEnd: true }), { kind: "merge", with: "next" }, type);
    assert.deepEqual(decided(type, { atUnitEnd: true, isLastUnit: true }), { kind: "refuse" }, type);
    assert.deepEqual(decided(type, { atUnitStart: true }), { kind: "typing" }, type);
  }
});

test("a selection over several units is deleted or typed over by Lahe", () => {
  for (const type of [...BACKWARD, ...FORWARD, "deleteByCut"]) assert.deepEqual(decided(type, OVER_UNITS), { kind: "delete span" }, type);
  for (const type of ["insertText", "insertReplacementText"]) {
    assert.deepEqual(decided(type, OVER_UNITS), { kind: "type over" }, type);
    assert.deepEqual(decided(type, SELECTED), { kind: "typing" }, type);
  }
});

test("a paste and a drop are plain text", () => {
  for (const type of PLAIN) assert.deepEqual(decided(type), { kind: "insert plain" }, type);
});

test("bold and italic are the browser's, and no other format is anyone's", () => {
  assert.deepEqual(decided("formatBold"), { kind: "browser" });
  assert.deepEqual(decided("formatItalic"), { kind: "browser" });
  for (const type of ["formatUnderline", "formatStrikeThrough", "formatIndent", "formatSetBlockTextDirection"]) {
    assert.deepEqual(decided(type), { kind: "refuse" }, type);
  }
});

test("lists, rules and links an engine offers are refused", () => {
  for (const type of ["insertOrderedList", "insertUnorderedList", "insertHorizontalRule", "insertLink", "insertTranspose"]) {
    assert.deepEqual(decided(type), { kind: "refuse" }, type);
  }
});

const MID_BLOCK: EnterFacts = { isLine: false, tag: "p", atStart: false, atEnd: false, isEmpty: false, isLastItem: false };

function enter(tag: string, facts: Partial<EnterFacts> = {}): string | null {
  return enterFor({ ...MID_BLOCK, tag, ...facts });
}

test("what Enter does at the start, in the middle and at the end of each kind of unit", () => {
  const start = { atStart: true };
  const end = { atEnd: true };
  for (const tag of ["p", "h2", "h3", "h4"]) {
    assert.deepEqual([enter(tag, start), enter(tag), enter(tag, end)], ["split", "split", "sibling"], tag);
  }
  for (const tag of ["h1", "h5", "h6", "blockquote", "pre", "div"]) {
    assert.deepEqual([enter(tag, start), enter(tag), enter(tag, end)], [null, "split", "sibling"], tag);
  }
  assert.deepEqual([enter("li", start), enter("li"), enter("li", end)], ["new_item", "new_item", "new_item"]);
});

test("Enter in an empty item ends the list when it is the last one", () => {
  const empty = { atStart: true, atEnd: true, isEmpty: true };
  assert.equal(enter("li", { ...empty, isLastItem: true }), "end_list");
  assert.equal(enter("li", empty), "new_item");
  assert.equal(enter("li", { atEnd: true, isLastItem: true }), "new_item");
});

test("an empty title takes a paragraph after it", () => {
  assert.equal(enter("h1", { atStart: true, atEnd: true, isEmpty: true }), "sibling");
});

test("Shift-Enter is a line everywhere", () => {
  for (const tag of ["p", "h1", "li"]) assert.equal(enter(tag, { isLine: true, atStart: true }), "line", tag);
});

test("only a new block makes the edit larger", () => {
  assert.deepEqual((["sibling", "split", "end_list", "new_item", "line"] as const).map(growsEdit), [true, true, true, false, false]);
});

test("the second half of a split keeps a tag a new block may have, and is a paragraph otherwise", () => {
  for (const tag of ["p", "h2", "h3", "h4"]) assert.equal(tailTagFor(tag), tag);
  for (const tag of ["h1", "h5", "h6", "blockquote", "pre", "div", "td"]) assert.equal(tailTagFor(tag), "p");
});

test("the types a block may become", () => {
  const block = { isItem: false, isLastItem: false };
  const all = ["p", "h2", "h3", "h4", "ul", "ol"];
  for (const blockTag of ["p", "h2", "h3", "h4"]) assert.deepEqual([...allowedTypes({ blockTag, ...block })], all);
  for (const blockTag of ["h1", "h5", "blockquote", "pre", "div"]) assert.equal(allowedTypes({ blockTag, ...block }).size, 0);
  for (const blockTag of ["ul", "ol"]) {
    assert.deepEqual([...allowedTypes({ blockTag, isItem: true, isLastItem: false })], ["ul", "ol"]);
    assert.deepEqual([...allowedTypes({ blockTag, isItem: true, isLastItem: true })], ["p", "ul", "ol"]);
    assert.deepEqual([...allowedTypes({ blockTag, ...block })], ["ul", "ol"]);
  }
});

test("a blank line starts a block and a line end is a break, in every system's spelling", () => {
  assert.deepEqual(plainPieces("one"), [["one"]]);
  assert.deepEqual(plainPieces("one\ntwo\n\nthree"), [["one", "two"], ["three"]]);
  assert.deepEqual(plainPieces("one\r\ntwo\r\n \t\r\n\r\nthree\rfour"), [["one", "two"], ["three", "four"]]);
  assert.deepEqual(plainPieces("\n\none\n"), [[""], ["one", ""]]);
  assert.deepEqual(plainPieces("<b>one</b>"), [["<b>one</b>"]]);
});

for (const [name, keyCode] of [["Escape, which closes its list", 27], ["Enter, which takes a word", 13], ["a Cmd chord", 90]] as const) {
  test(name + ", belongs to the input method while it composes", () => {
    assert.equal(isInputMethodKey({ isComposing: true, keyCode }), true);
    assert.equal(isInputMethodKey({ isComposing: false, keyCode: 229 }), true, "WebKit's code for the key that ends a word");
    assert.equal(isInputMethodKey({ isComposing: false, keyCode }), false);
    assert.equal(isInputMethodKey({ keyCode }), false);
  });
}
