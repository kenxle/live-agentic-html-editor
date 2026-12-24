/*
 * read-when: Changing src/server/system/source-stamp.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  serverPredatesSource,
  REASON,
  reasonSentence,
  roots,
  sourceRootsOf
} from "../../../../src/server/system/source-stamp.ts";

const REPO = path.join(import.meta.dirname, "..", "..", "..", "..");
const STARTED_MS = Date.UTC(2026, 0, 1, 12, 0, 0);
const STARTED = new Date(STARTED_MS).toISOString();

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-source-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function fileAt(root: string, relative: string, whenMs: number): string {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "// stand-in for a file the helper loads\n");
  fs.utimesSync(file, whenMs / 1000, whenMs / 1000);
  return file;
}

function setSourceDir(t: TestContext, value: string): void {
  const saved = process.env["LAHE_SOURCE_DIR"];
  process.env["LAHE_SOURCE_DIR"] = value;
  t.after(() => {
    if (saved === undefined) Reflect.deleteProperty(process.env, "LAHE_SOURCE_DIR");
    else process.env["LAHE_SOURCE_DIR"] = saved;
  });
}

test("a helper that started after the last source change is not stale", (t) => {
  const source = tempDir(t);
  fileAt(source, "service/reviews.js", STARTED_MS - 60000);
  assert.deepEqual(serverPredatesSource(STARTED, { roots: [source] }), {
    stale: false,
    serverStartedMs: STARTED_MS,
    sourceMtimeMs: STARTED_MS - 60000
  });
});

test("a source file changed after the helper started makes it stale, at any depth", (t) => {
  const source = tempDir(t);
  fileAt(source, "service/reviews.js", STARTED_MS - 60000);
  fileAt(source, "shared/deeper/review_format.js", STARTED_MS + 1000);
  assert.deepEqual(serverPredatesSource(STARTED, { roots: [source] }), {
    stale: true,
    serverStartedMs: STARTED_MS,
    sourceMtimeMs: STARTED_MS + 1000
  });
});

test("symlinks are neither followed nor counted", (t) => {
  const source = tempDir(t);
  const elsewhere = tempDir(t);
  fileAt(source, "old.js", STARTED_MS - 60000);
  const newer = fileAt(elsewhere, "new.js", STARTED_MS + 1000);
  fs.symlinkSync(newer, path.join(source, "linked-file.js"));
  fs.symlinkSync(elsewhere, path.join(source, "linked-folder"));
  assert.equal(serverPredatesSource(STARTED, { roots: [source] }).stale, false);
});

test("a check that cannot tell never says stale", (t) => {
  const source = tempDir(t);
  fileAt(source, "new.js", STARTED_MS + 1000);
  for (const startedAt of ["", "not an instant", undefined, null, 17]) {
    assert.deepEqual(serverPredatesSource(startedAt, { roots: [source] }), {
      stale: false,
      serverStartedMs: null,
      sourceMtimeMs: null
    });
  }
  const empty = tempDir(t);
  for (const root of [empty, path.join(empty, "nothing-here")]) {
    assert.deepEqual(serverPredatesSource(STARTED, { roots: [root] }), {
      stale: false,
      serverStartedMs: STARTED_MS,
      sourceMtimeMs: null
    });
  }
});

test("the roots are this clone's own code, never dist, and LAHE_SOURCE_DIR replaces them", (t) => {
  setSourceDir(t, "relative/folder");
  assert.deepEqual(roots(), [path.join(REPO, "src"), path.join(REPO, "vendor")]);
  assert.deepEqual(sourceRootsOf("/x/clone"), [path.join("/x/clone", "src"), path.join("/x/clone", "vendor")]);
  const scratch = tempDir(t);
  process.env["LAHE_SOURCE_DIR"] = scratch;
  assert.deepEqual(roots(), [scratch]);
  fileAt(scratch, "new.js", STARTED_MS + 1000);
  assert.equal(serverPredatesSource(STARTED).stale, true);
});

test("the reason is spelled once, and starts a sentence when asked", () => {
  assert.equal(REASON, "the helper was older than the code in this clone");
  assert.equal(reasonSentence(", so it was restarted."), "The helper was older than the code in this clone, so it was restarted.");
});
