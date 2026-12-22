/*
 * read-when: Changing src/browser/library-page/wording.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { TEXT, fill, plural, withoutFinalPeriod } from "../../../../src/browser/library-page/wording.ts";

test("fill replaces the blanks it has a value for and leaves the others", () => {
  assert.equal(fill("{a} and {b}", { a: "one" }), "one and {b}");
  assert.equal(fill("{n} reviews", { n: 0 }), "0 reviews");
});

test("fill puts a value in as it is, braces and dollar signs included", () => {
  assert.equal(fill("{a} {b}", { a: "{b}", b: "$& $1" }), "{b} $& $1");
  assert.equal(fill("{toString}", {}), "{toString}");
});

test("plural takes the singular for one only", () => {
  assert.equal(plural(1, "review", "reviews"), "1 review");
  assert.equal(plural(0, "review", "reviews"), "0 reviews");
  assert.equal(plural(2, "review", "reviews"), "2 reviews");
});

test("withoutFinalPeriod drops final periods and spaces", () => {
  assert.equal(withoutFinalPeriod("No. . "), "No");
  assert.equal(withoutFinalPeriod("a.b"), "a.b");
});

test("the sentence nothing reads is gone", () => {
  assert.equal(Object.hasOwn(TEXT, "EXPIRED"), false);
});
