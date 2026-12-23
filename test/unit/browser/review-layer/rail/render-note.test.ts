/*
 * read-when: A test of what the rail says about a page drawn in a plain style fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { renderNoteText } from "../../../../../src/browser/review-layer/rail/render-note.ts";
import { RENDER_NOTE } from "../../../../../src/contract/markers.ts";

const INSTALL = "Ask your agent to install pandoc to get the correct styles";

test("a page drawn plain because pandoc was slow says it will be drawn again", () => {
  assert.equal(
    renderNoteText(RENDER_NOTE.SLOW),
    "This page is in a plain style because the computer was busy. Lahe will draw it again by itself."
  );
});

test("a page pandoc could not draw says so, and does not ask for an install", () => {
  assert.equal(renderNoteText(RENDER_NOTE.FAILED), "Pandoc could not draw this page, so some blocks show as plain text.");
});

test("a page drawn with no pandoc asks for it, and so does a reason this rail does not know", () => {
  assert.equal(renderNoteText(RENDER_NOTE.MISSING), INSTALL);
  assert.equal(renderNoteText("a reason from a newer helper"), INSTALL);
  assert.equal(renderNoteText(""), INSTALL);
});
