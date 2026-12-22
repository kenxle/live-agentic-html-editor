/*
 * read-when: Changing src/server/rendering/style-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkFolder, readOnce, sortedNames } from "../../../../src/server/rendering/style-files.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

test("a file is read once, and each way it cannot be has its own words", () => {
  const dir = tempDir("lahe-style-files-");
  const file = path.join(dir, "a.css");
  fs.writeFileSync(file, "body{}");
  const read = readOnce(file, 100, "a.css");
  assert.ok(read.ok);
  assert.equal(read.unchanged, false);
  assert.equal(read.file.bytes.toString("utf8"), "body{}");
  assert.deepEqual(readOnce(path.join(dir, "none"), 100, "none"), { ok: false, missing: true, reason: "none is missing" });
  assert.deepEqual(readOnce(dir, 100, "d"), { ok: false, notAFile: true, reason: "d is not a regular file" });
  fs.symlinkSync(file, path.join(dir, "link.css"));
  assert.deepEqual(readOnce(path.join(dir, "link.css"), 100, "link.css"), {
    ok: false,
    reason: "link.css is a symlink; a style's files are read from real files only"
  });
  assert.deepEqual(readOnce(file, 3, "a.css"), { ok: false, reason: "a.css is too large: 6 bytes, and the limit is 0.0029296875 KB" });
});

test("a file to be served has one link and lies inside the styles folder", () => {
  const root = tempDir("lahe-style-files-root-");
  const outside = tempDir("lahe-style-files-out-");
  fs.writeFileSync(path.join(outside, "a.css"), "x");
  fs.symlinkSync(outside, path.join(root, "folder"));
  assert.deepEqual(readOnce(path.join(root, "folder", "a.css"), 100, "a.css", { servedFrom: root }), {
    ok: false,
    reason: "a.css resolves outside the styles folder"
  });
  const inside = path.join(root, "b.css");
  fs.writeFileSync(inside, "x");
  fs.linkSync(inside, path.join(outside, "b.css"));
  assert.deepEqual(readOnce(inside, 100, "b.css", { servedFrom: root }), { ok: false, reason: "b.css has more than one hard link" });
  assert.equal(readOnce(inside, 100, "b.css").ok, true);
});

test("an unchanged file is answered from what was kept, without reading it", (t) => {
  const file = path.join(tempDir("lahe-style-files-kept-"), "a.css");
  fs.writeFileSync(file, "one");
  const first = readOnce(file, 100, "a.css");
  assert.ok(first.ok);
  const reads = t.mock.method(fs, "readFileSync");
  const second = readOnce(file, 100, "a.css", { kept: first.file });
  assert.ok(second.ok);
  assert.equal(second.unchanged, true);
  assert.equal(second.file.bytes, first.file.bytes);
  assert.equal(reads.mock.callCount(), 0);
  fs.writeFileSync(file, "three");
  const third = readOnce(file, 100, "a.css", { kept: first.file });
  assert.ok(third.ok);
  assert.equal(third.unchanged, false);
  assert.equal(reads.mock.callCount(), 1);
});

test("a folder is really a folder, and its names come in order", () => {
  const dir = tempDir("lahe-style-files-folder-");
  fs.writeFileSync(path.join(dir, "b"), "");
  fs.writeFileSync(path.join(dir, "a"), "");
  assert.deepEqual(checkFolder(dir, "d"), { ok: true });
  assert.deepEqual(sortedNames(dir), ["a", "b"]);
  assert.deepEqual(checkFolder(path.join(dir, "none"), "n"), { ok: false, missing: true, reason: "n is missing" });
  assert.deepEqual(checkFolder(path.join(dir, "a"), "a"), { ok: false, reason: "a is not a folder" });
  fs.symlinkSync(dir, path.join(dir, "self"));
  assert.deepEqual(checkFolder(path.join(dir, "self"), "s"), { ok: false, reason: "s is a symlink; a style is read from real folders only" });
});
