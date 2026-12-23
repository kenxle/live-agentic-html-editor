/*
 * read-when: Changing src/server/rendering/frontmatter.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { onlyStyleLine, splitFrontmatter, styleFromFrontmatter } from "../../../../src/server/rendering/frontmatter.ts";

test("frontmatter is the block between --- on the first line and the next --- line", () => {
  assert.deepEqual(splitFrontmatter("---\ntitle: a\n---\nbody\n"), { frontmatter: "title: a", body: "body\n" });
  assert.deepEqual(splitFrontmatter("---\r\ntitle: a\r\n---"), { frontmatter: "title: a", body: "" });
  assert.deepEqual(splitFrontmatter("text\n---\nx\n---\n"), { frontmatter: null, body: "text\n---\nx\n---\n" });
  assert.deepEqual(splitFrontmatter("---\nnever closed\n"), { frontmatter: null, body: "---\nnever closed\n" });
});

test("an empty block is still a block", () => {
  assert.deepEqual(splitFrontmatter("---\n---\nbody"), { frontmatter: "", body: "body" });
});

test("the style line is exactly lahe-style at the start of a line, unquoted, and the first good one wins", () => {
  assert.deepEqual(styleFromFrontmatter("title: a\nlahe-style: sample  \nlahe-style: other"), { id: "sample", line: 1 });
  assert.deepEqual(styleFromFrontmatter("lahe-style: Bad\nlahe-style:good"), { id: "good", line: 1 });
  assert.deepEqual(styleFromFrontmatter("lahe-style: international"), { id: "international", line: 0 });
  for (const line of [
    'lahe-style: "sample"',
    "lahe-style: ../sample",
    'lahe-style: a"><script>',
    " lahe-style: sample",
    "Lahe-Style: sample",
    "lahe-style: two words",
    "lahe-style:"
  ]) {
    assert.equal(styleFromFrontmatter(line), null, line);
  }
  assert.equal(styleFromFrontmatter(null), null);
});

test("a block holding only the style line and blank lines is the style line alone", () => {
  const style = styleFromFrontmatter("\nlahe-style: sample\n");
  assert.equal(onlyStyleLine("\nlahe-style: sample\n", style), true);
  assert.equal(onlyStyleLine("title: a\nlahe-style: sample", styleFromFrontmatter("title: a\nlahe-style: sample")), false);
  assert.equal(onlyStyleLine("", null), false);
});
