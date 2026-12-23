/*
 * read-when: Changing how bold, italic or an editable block is set up, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { EDITABLE_ATTRS, prepareCommands } from "../../../../../src/browser/review-layer/editing/format-words.ts";

test("the engines are told to write tags and never a style attribute, and a paragraph for Enter", () => {
  const asked: (readonly [string, boolean, string | undefined])[] = [];
  prepareCommands({
    execCommand: (command, showUi, value) => {
      asked.push([command, showUi, value]);
      return true;
    },
    queryCommandState: () => false
  });
  assert.deepEqual(asked, [["styleWithCSS", false, "false"], ["defaultParagraphSeparator", false, "p"]]);
});

test("an editable block has the platform's rewriting turned off", () => {
  assert.deepEqual(EDITABLE_ATTRS, {
    contenteditable: "true",
    spellcheck: "false",
    autocorrect: "off",
    autocapitalize: "off",
    "data-gramm": "false"
  });
});
