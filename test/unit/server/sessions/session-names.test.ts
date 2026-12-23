/*
 * read-when: Changing src/server/sessions/session-names.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, fitName, handoffName, NAME_MAX, NAME_SOURCE_PAGE } from "../../../../src/server/sessions/session-names.ts";

test("a name is plain text: trimmed, control characters stripped, capped at 80 characters", () => {
  assert.equal(cleanName("  lahe updates 9/16  "), "lahe updates 9/16");
  assert.equal(cleanName("two\nlines\tandbell"), "twolinesandbell");
  assert.equal(cleanName("x".repeat(200))?.length, NAME_MAX);
  assert.equal(NAME_MAX, 80);
  assert.equal(Array.from(cleanName("\u{1F600}".repeat(100)) ?? "").length, 80);
  assert.equal(cleanName("a\u202Eb\u2066c\u2069d"), "abcd");
  assert.equal(cleanName("x\u200By\u200Fz\uFEFF"), "xyz");
  assert.equal(cleanName("one\u2028two\u2029three"), "onetwothree");
  assert.equal(cleanName("\u202A\u202B\u202C\u202D\u202E\u2067\u2068"), null);
  assert.equal(cleanName("a\u007Fb\u009Fc\u0000"), "abc");
  assert.equal(cleanName("<b>bold</b>"), "<b>bold</b>");
});

test("an empty, blank or missing name is no name", () => {
  for (const value of ["", "   \n ", null, undefined, 42, ["a"]]) assert.equal(cleanName(value), null, JSON.stringify(value));
});

test("a title that fits is kept whole, with no ellipsis", () => {
  assert.equal(fitName("Short Title"), "Short Title");
  assert.equal(fitName("  two\n\n  words\t"), "two words");
  assert.equal(fitName("x".repeat(NAME_MAX)), "x".repeat(NAME_MAX));
  assert.equal(fitName("   "), null);
  assert.equal(fitName(7), null);
});

test("a long title is cut where a word ends and closed with an ellipsis, within 80", () => {
  const words = "word, ".repeat(30);
  assert.equal(fitName(words), "word, ".repeat(12) + "word\u2026");
  assert.equal(fitName("a".repeat(79) + " tail"), "a".repeat(79) + "\u2026");
  assert.equal(fitName("a".repeat(70) + " - " + "b".repeat(20)), "a".repeat(70) + "\u2026");
  const cut = fitName("x".repeat(NAME_MAX + 10));
  assert.equal(cut, "x".repeat(79) + "\u2026");
  assert.equal(Array.from(fitName("\u{1F600}".repeat(100)) ?? "").length, 80);
});

test("a hand-off carries the human's name, and never one a page chose", () => {
  assert.equal(handoffName({ name: "  the window " }), "the window");
  assert.equal(handoffName({ name: "a title", name_source: NAME_SOURCE_PAGE }), null);
  assert.equal(handoffName({}), null);
  assert.equal(handoffName(null), null);
  assert.equal(handoffName(undefined), null);
});
