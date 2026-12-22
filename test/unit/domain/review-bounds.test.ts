/*
 * read-when: Changing src/domain/review-bounds.ts, or how a cut shows, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AFTER_HISTORY_MAX,
  BEFORE_MAX,
  CONTEXT_MAX,
  REPLY_FILES_MAX,
  REPLY_TEXT_MAX,
  TRUNCATION_MARKER,
  boundData,
  boundFiles,
  boundHistory,
  truncationMarker
} from "../../../src/domain/review-bounds.ts";

test("the limits and the marker are these", () => {
  assert.deepEqual([BEFORE_MAX, CONTEXT_MAX, REPLY_TEXT_MAX, REPLY_FILES_MAX, AFTER_HISTORY_MAX], [2000, 400, 20000, 100, 50]);
  assert.equal(TRUNCATION_MARKER, "[... bounded here. {n} more characters of page text.]");
  assert.equal(truncationMarker(7), "[... bounded here. 7 more characters of page text.]");
});

test("text over the limit is cut and says how much went, and anything else comes back as text", () => {
  assert.equal(boundData("abcdef", 3), "abc [... bounded here. 3 more characters of page text.]");
  assert.equal(boundData("abc", 3), "abc");
  assert.equal(boundData(5, 3), "5");
  assert.equal(boundData(""), "");
  assert.equal(boundData(null), null);
  assert.equal(boundData(undefined), null);
  assert.equal(boundData("x".repeat(2001)), "x".repeat(2000) + " [... bounded here. 1 more characters of page text.]");
  assert.equal(boundData("x".repeat(5000), Infinity), "x".repeat(5000));
});

test("reply files keep the strings, at most 100 of them, each bounded", () => {
  assert.deepEqual(boundFiles("a.md"), []);
  assert.deepEqual(boundFiles(["a", 1, null, "b"]), ["a", "b"]);
  const many = boundFiles([1, ...[...Array(150).keys()].map((index) => "f" + String(index))]);
  assert.equal(many.length, 100);
  assert.equal(many[99], "f99");
  assert.equal(boundFiles(["y".repeat(401)])[0], "y".repeat(400) + " [... bounded here. 1 more characters of page text.]");
});

test("history keeps the newest 50 entries, bounded, and the cap applies before anything is skipped", () => {
  assert.deepEqual(boundHistory(null), []);
  assert.deepEqual(boundHistory([{ rev: "2", after: 5, at: "" }, null, "x"]), [
    { rev: null, after: "5", after_html: null, at: null }
  ]);
  const history = [...Array(60).keys()].map((index) => (index === 59 ? null : { rev: index, after: "a", at: "t" }));
  const kept = boundHistory(history);
  assert.equal(kept.length, 49);
  assert.equal(kept[0]?.rev, 10);
  assert.equal(boundHistory([{ after: "z".repeat(2001), after_html: "h" }])[0]?.after?.startsWith("z".repeat(2000) + " [..."), true);
});
