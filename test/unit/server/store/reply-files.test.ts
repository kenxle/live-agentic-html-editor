/*
 * read-when: Changing src/server/store/reply-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { discover, readFrom } from "../../../../src/server/store/reply-files.ts";
import { ensureReviewDir, reviewDir } from "../../../../src/server/store/state-dir.ts";

const REVIEW = "reply-files-review";
const BAD_NAME = "reply file name is not replies.jsonl or replies-<agent>.jsonl";

function folder(t: TestContext): { readonly dir: string; readonly review: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-replyfiles-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  ensureReviewDir(dir, REVIEW);
  return { dir, review: reviewDir(dir, REVIEW) };
}

test("an unsafe agent segment in a filename is ignored and said, and a file that never claimed to be one is not", (t) => {
  const { dir, review } = folder(t);
  fs.writeFileSync(path.join(review, "replies-..%2fetc.jsonl"), "{}\n");
  fs.writeFileSync(path.join(review, "notes.txt"), "not a reply file\n");
  fs.writeFileSync(path.join(review, "replies-zed.jsonl"), "{}\n");
  fs.writeFileSync(path.join(review, "replies.jsonl"), "{}\n");
  const found = discover(dir, REVIEW);
  assert.deepEqual(
    found.files.map((one) => [one.file, one.agent]),
    [
      ["replies-zed.jsonl", "zed"],
      ["replies.jsonl", null]
    ]
  );
  assert.deepEqual(found.ignored, [{ file: "replies-..%2fetc.jsonl", reason: BAD_NAME }]);
});

test("a symlink named like a reply file is not one", (t) => {
  const { dir, review } = folder(t);
  const outside = path.join(dir, "outside.jsonl");
  fs.writeFileSync(outside, '{"item":"x"}\n');
  fs.symlinkSync(outside, path.join(review, "replies-x.jsonl"));
  assert.deepEqual(discover(dir, REVIEW), { files: [], ignored: [] });
});

test("a review with no folder has no reply files", (t) => {
  const { dir } = folder(t);
  assert.deepEqual(discover(dir, "nobody"), { files: [], ignored: [] });
});

test("whole lines only, and a file cut at every byte then completed gives the same lines", (t) => {
  const { review } = folder(t);
  const file = path.join(review, "replies.jsonl");
  const text = '{"text":"one \u2014 dash"}\n{"text":"caf\u00e9 \ud83d\ude00"}\n\n{"text":"three"}\n';
  const bytes = Buffer.from(text, "utf8");
  const wanted = text.split("\n").slice(0, -1);
  for (let cut = 0; cut <= bytes.length; cut += 1) {
    fs.writeFileSync(file, bytes.subarray(0, cut));
    const first = readFrom(file, 0);
    assert.equal(first.offset, bytes.subarray(0, cut).lastIndexOf(0x0a) + 1, "the offset at cut " + String(cut));
    fs.writeFileSync(file, bytes);
    const second = readFrom(file, first.offset);
    assert.deepEqual([...first.lines, ...second.lines], wanted, "cut at " + String(cut));
    assert.equal(second.offset, bytes.length);
  }
});

test("a file shorter than the last read is read again from the start, and a gone one reads as empty", (t) => {
  const { review } = folder(t);
  const file = path.join(review, "replies.jsonl");
  fs.writeFileSync(file, "a\n");
  assert.deepEqual(readFrom(file, 40), { lines: ["a"], offset: 2, refolded: true });
  assert.deepEqual(readFrom(file, 2), { lines: [], offset: 2, refolded: false });
  assert.deepEqual(readFrom(file + ".gone", 2), { lines: [], offset: 0, refolded: false });
});
