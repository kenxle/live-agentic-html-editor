/*
 * read-when: Changing src/server/store/real-paths.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { likely, realOrNull, refresh } from "../../../../src/server/store/real-paths.ts";

function folder(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-real-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("a path through a folder link leads where the link says, and follows it on the next turn", async (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, "one"));
  fs.mkdirSync(path.join(dir, "two"));
  fs.writeFileSync(path.join(dir, "one", "a.md"), "a");
  fs.writeFileSync(path.join(dir, "two", "a.md"), "a");
  fs.symlinkSync(path.join(dir, "one"), path.join(dir, "latest"));
  const file = path.join(dir, "latest", "a.md");
  assert.equal(likely(file), path.join(dir, "one", "a.md"));
  fs.unlinkSync(path.join(dir, "latest"));
  fs.symlinkSync(path.join(dir, "two"), path.join(dir, "latest"));
  await nextTurn();
  assert.equal(likely(file), path.join(dir, "two", "a.md"));
});

test("a missing file has the path it would have, and is found once it is there", (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, "real"));
  fs.symlinkSync("real", path.join(dir, "link"));
  const file = path.join(dir, "link", "soon.md");
  assert.equal(likely(file), path.join(dir, "real", "soon.md"));
  fs.writeFileSync(path.join(dir, "real", "soon.md"), "a");
  assert.equal(likely(file), path.join(dir, "real", "soon.md"));
});

test("past forty links the path is left as spelled", (t) => {
  const dir = folder(t);
  fs.symlinkSync(path.join(dir, "b"), path.join(dir, "a"));
  fs.symlinkSync(path.join(dir, "a"), path.join(dir, "b"));
  const file = path.join(dir, "a", "x");
  assert.ok(likely(file).endsWith("x"));
});

test("refresh forgets a path the disk disagrees with, and keeps one it agrees with", (t) => {
  const dir = folder(t);
  const real = path.join(dir, "kept");
  fs.mkdirSync(real);
  const file = path.join(real, "a.md");
  fs.writeFileSync(file, "a");
  assert.equal(likely(file), file);
  fs.mkdirSync(path.join(dir, "other"));
  fs.writeFileSync(path.join(dir, "other", "a.md"), "a");
  fs.renameSync(real, path.join(dir, "gone"));
  fs.symlinkSync(path.join(dir, "other"), real);
  assert.equal(likely(file), file, "a real folder turned into a link is not seen by likely alone");
  refresh(file);
  assert.equal(likely(file), path.join(dir, "other", "a.md"));
});

test("realOrNull answers null for what is not there", (t) => {
  const dir = folder(t);
  assert.equal(realOrNull(path.join(dir, "no")), null);
  assert.equal(realOrNull(dir), dir);
});
