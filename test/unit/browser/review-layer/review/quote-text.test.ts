/*
 * read-when: Changing how the reviewer's words are compared with the page's, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PAINT_MAX_TEXT_RATIO,
  collapseForMatch,
  paintableSize,
  rawIndexOfCollapsed,
  soleIndexOf,
  tailBegins
} from "../../../../../src/browser/review-layer/review/quote-text.ts";

test("both sides of a comparison collapse the same way", () => {
  assert.equal(collapseForMatch("  the third   week \n was  "), "the third week was");
  assert.equal(collapseForMatch("the third\tweek"), "the third week");
  assert.equal(collapseForMatch("the\u200bthird week"), "thethird week");
  assert.equal(collapseForMatch(null), "");
});

test("the reviewer's words are located only when exactly one place holds them", () => {
  const page = "one two three two one";
  assert.equal(soleIndexOf(page, "three"), 8);
  assert.equal(soleIndexOf(page, "two"), -1);
  assert.equal(soleIndexOf(page, "four"), -1);
  assert.equal(soleIndexOf("", "two"), -1);
  assert.equal(soleIndexOf(page, ""), -1);
});

test("a whole-element paint stops at twice the region it was minted from", () => {
  assert.equal(PAINT_MAX_TEXT_RATIO, 2);
  assert.equal(paintableSize("abcd", "abcd"), true);
  assert.equal(paintableSize("abcd", "abcd efg"), true);
  assert.equal(paintableSize("abcd", "abcdefgh"), true);
  assert.equal(paintableSize("abcd", "abcdefghi"), false);
  const passage = "The third week is where a comeback stops being about willpower.";
  const whole = ["Coming back from a layoff", passage, "Everything else on this page holds still."].join(" ");
  assert.equal(paintableSize(passage, whole), false);
  assert.equal(paintableSize("abcd", "\n    abcd\n  "), true);
  assert.equal(paintableSize("", "abcd"), false);
  assert.equal(paintableSize("abcd", ""), false);
});

test("a character of the collapsed text can be pointed back at where it came from", () => {
  const raw = "\n   The third\n   week  \n";
  const text = collapseForMatch(raw);
  assert.equal(text, "The third week");
  const at = text.indexOf("week");
  assert.equal(raw.charAt(rawIndexOfCollapsed(raw, at)), "w");
  assert.equal(raw.charAt(rawIndexOfCollapsed(raw, at + 3)), "k");
  assert.equal(raw.charAt(rawIndexOfCollapsed(raw, 0)), "T");
  assert.match(raw.charAt(rawIndexOfCollapsed(raw, 9)), /\s/);
  assert.equal(rawIndexOfCollapsed(raw, text.length + 5), -1);
  assert.equal(rawIndexOfCollapsed(raw, -1), -1);
});

test("the tail of a text begins a quote only when some end of it is a start of the quote", () => {
  assert.equal(tailBegins("We hold the line", "line and then some"), true);
  assert.equal(tailBegins("We hold the line", "the line and then some"), true);
  assert.equal(tailBegins("We hold the line", "We hold the line"), true);
  assert.equal(tailBegins("We hold the line", "something else"), false);
  assert.equal(tailBegins("We hold the line", "hold the lines differently"), true);
  assert.equal(tailBegins("We hold the line", "the liner"), true);
  assert.equal(tailBegins("We hold the line.", "the line and"), false);
  assert.equal(tailBegins("", "a"), false);
  assert.equal(tailBegins("a", ""), false);
});
