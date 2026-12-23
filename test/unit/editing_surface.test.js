// read-when: Changing the pure core of the edit surface (which commands exist, what a capture keeps), or when its tests fail.

// The parts of the edit surface that are decisions rather than DOM.
//
// Everything that needs a caret, a repaint, or a real keystroke is a browser
// test (test/browser/editing_*.spec.js), because those are the mechanisms under
// test and there is no honest way to check them without a browser. What is here
// is which commands exist and what a capture keeps. What counts as a change, and
// what undo leaves behind, is in test/unit/browser/review-layer/editing/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const editing = require("../../src/layer/editing.js");
const gestures = require("../../src/shared/gestures.js");
const normalize = require("../../src/shared/normalize.js");

// capture() reads exactly two properties, so a plain object stands in for an
// element here without pretending to be one.
function block(text, html) {
  return { textContent: text, innerHTML: html === undefined ? text : html };
}

test("capture keeps the reviewer's words, and reads the block the way it renders", () => {
  const got = editing.capture(block("Warm up  for ten minutes.", 'Warm up  for <span data-lahe="wrap">ten</span> minutes.'));
  // The words are untouched. The double space is not a word: the page renders
  // it as one space, so the record says what the reviewer is looking at.
  assert.equal(got.text, "Warm up for ten minutes.");
  // The one direction that is required: nothing the library added reaches a
  // record (R23, R33). The wrapper goes, its contents stay.
  assert.equal(got.html.includes("data-lahe"), false);
  assert.equal(got.html.includes("ten"), true);
});

test("capture keeps a break the reviewer typed, in every shape Chrome writes it", () => {
  // Enter in the middle of a paragraph, as Chromium actually writes it into a
  // contenteditable block: a nested <p> and an &nbsp;. textContent reads this
  // as "Hello world.", identical to the text before the break, which is how the
  // whole edit used to be thrown away as a no-op.
  const split = editing.capture(block("Hello world.", "Hello<p>&nbsp;world.</p>"));
  assert.equal(split.text, "Hello\n\nworld.", "a paragraph break is a blank line");

  // Shift-Enter, which writes a <br>.
  const line = editing.capture(block("Hello world.", "Hello<br>&nbsp;world."));
  assert.equal(line.text, "Hello\nworld.", "a line break is one newline");

  // Enter at the end, then typing: two paragraphs.
  const two = editing.capture(block("Hello world.Second para.", "Hello world.<p>Second para.</p>"));
  assert.equal(two.text, "Hello world.\n\nSecond para.");
});

test("capture of nothing is nulls, not empty strings", () => {
  assert.deepEqual(editing.capture(null), { text: null, html: null });
});

test("the formatting commands are closed to the two R24 allows for v1", () => {
  assert.deepEqual(Object.keys(editing.COMMANDS).sort(), ["bold", "italic"]);
  // The gesture table names the same two. Two spellings of one closed list is
  // how a command ends up with a button and no meaning.
  assert.deepEqual(gestures.FORMAT_COMMANDS.slice().sort(), Object.keys(editing.COMMANDS).sort());
  const surface = editing.createEditing({ document: null, reviewId: "r1" });
  assert.throws(
    () => surface.format("insertHorizontalRule"),
    /not one of the commands R24 allows/,
    "a command this tool never decided to support is refused, not passed through"
  );
});

test("styleWithCSS is off at boot, because R35 forbids writing a style attribute", () => {
  const boot = editing.BOOT_COMMANDS.filter((row) => row.command === "styleWithCSS");
  assert.equal(boot.length, 1);
  assert.equal(boot[0].value, false);
});

test("what each formatting gesture writes, so all three engines record one thing", () => {
  assert.equal(editing.formatShapeFor("bold", gestures.FORMAT.APPLY), "strong");
  assert.equal(editing.formatShapeFor("italic", gestures.FORMAT.APPLY), "em");
  // The two tags the tool had to mint, taken from the normalizer rather than
  // spelled a second time here.
  assert.equal(editing.formatShapeFor("bold", gestures.FORMAT.REMOVE), normalize.NOT_BOLD_TAG);
  assert.equal(editing.formatShapeFor("italic", gestures.FORMAT.REMOVE), normalize.NOT_ITALIC_TAG);
  assert.equal(editing.formatShapeFor("underline", gestures.FORMAT.APPLY), null);
  // And the structural comparison knows all four, or a record carrying a reset
  // would compare equal to the block it came from.
  assert.ok(normalize.STRUCTURAL_TAGS.indexOf(normalize.NOT_BOLD_TAG) !== -1);
  assert.ok(normalize.STRUCTURAL_TAGS.indexOf(normalize.NOT_ITALIC_TAG) !== -1);
});

test("the editable surface has the platform's rewriting turned off", () => {
  const attrs = editing.EDITABLE_ATTRS;
  assert.equal(attrs.contenteditable, "true");
  assert.equal(attrs.spellcheck, "false");
  assert.equal(attrs.autocorrect, "off");
  assert.equal(attrs.autocapitalize, "off");
});

test("committing nothing, with nothing open, does nothing", () => {
  const surface = editing.createEditing({ document: null, reviewId: "r1" });
  assert.equal(surface.isEditing(), false);
  assert.equal(surface.commit({ reason: "escape" }), null);
  assert.equal(surface.state().open, false);
});
