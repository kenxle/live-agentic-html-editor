/*
 * read-when: Changing src/server/rendering/place-beside.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { placeBeside, placeFile } from "../../../../src/server/rendering/place-beside.ts";

interface World {
  readonly source: string;
  readonly target: string;
  readonly elsewhere: string;
}

function world(text = "the font bytes"): World {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-beside-")));
  const source = path.join(dir, "original.woff2");
  fs.writeFileSync(source, text);
  return { source, target: path.join(dir, "copy.woff2"), elsewhere: path.join(dir, "elsewhere") };
}

function writes(t: TestContext): () => number {
  const rename = t.mock.method(fs, "renameSync");
  return () => rename.mock.callCount();
}

function copyOf(w: World): string {
  return fs.readFileSync(w.target, "utf8");
}

test("the first placing writes the file, and the next writes nothing and reads nothing", (t) => {
  const w = world();
  const written = writes(t);
  assert.equal(placeFile(w.target, w.source), "written");
  assert.equal(copyOf(w), "the font bytes");
  const read = t.mock.method(fs, "readFileSync");
  const looked = t.mock.method(fs, "lstatSync");
  assert.equal(placeFile(w.target, w.source), "already-there");
  assert.equal(read.mock.callCount(), 0);
  assert.equal(looked.mock.callCount(), 2);
  assert.equal(written(), 1);
});

test("a copy this process never saw is left alone when its bytes are the original's", (t) => {
  const w = world();
  fs.writeFileSync(w.target, "the font bytes");
  const written = writes(t);
  assert.equal(placeFile(w.target, w.source), "already-there");
  assert.equal(written(), 0);
});

test("a copy this process never saw, of the right name and size and other bytes, is written over", () => {
  const w = world();
  fs.writeFileSync(w.target, "the font bytez");
  assert.equal(placeFile(w.target, w.source), "written");
  assert.equal(copyOf(w), "the font bytes");
});

test("a byte changed with the size and the times put back is caught", () => {
  const w = world();
  placeFile(w.target, w.source);
  const times = fs.statSync(w.target);
  fs.writeFileSync(w.target, "the font bytez");
  fs.utimesSync(w.target, times.atime, times.mtime);
  assert.equal(placeFile(w.target, w.source), "written");
  assert.equal(copyOf(w), "the font bytes");
});

test("a copy cut short is written again, seen before or not", () => {
  const w = world();
  fs.writeFileSync(w.target, "the font");
  assert.equal(placeFile(w.target, w.source), "written");
  fs.truncateSync(w.target, 3);
  assert.equal(placeFile(w.target, w.source), "written");
  assert.equal(copyOf(w), "the font bytes");
});

test("a new version of the original is placed", () => {
  const w = world();
  placeFile(w.target, w.source);
  fs.writeFileSync(w.source, "a newer face, longer");
  assert.equal(placeFile(w.target, w.source), "written");
  assert.equal(copyOf(w), "a newer face, longer");
});

test("a symlink at the target is refused, and what it points at is untouched", () => {
  for (const seen of [false, true]) {
    const w = world();
    fs.writeFileSync(w.elsewhere, "the font bytes");
    if (seen) placeFile(w.target, w.source);
    if (seen) fs.renameSync(w.target, w.target + ".moved");
    fs.symlinkSync(w.elsewhere, w.target);
    fs.writeFileSync(w.source, "something else");
    assert.throws(() => placeFile(w.target, w.source), /refusing to follow a symlink/);
    assert.equal(fs.readFileSync(w.elsewhere, "utf8"), "the font bytes");
    assert.equal(fs.lstatSync(w.target).isSymbolicLink(), true);
  }
});

test("a second hard link to the copy is replaced, so the copy has one name again", () => {
  for (const seen of [false, true]) {
    const w = world();
    if (seen) placeFile(w.target, w.source);
    else fs.writeFileSync(w.target, "the font bytes");
    fs.linkSync(w.target, w.elsewhere);
    assert.equal(placeFile(w.target, w.source), "written");
    assert.equal(fs.statSync(w.target).nlink, 1);
    assert.equal(fs.statSync(w.elsewhere).nlink, 1);
  }
});

test("a caller that already holds the file passes its bytes, which are what is written", () => {
  const w = world();
  const held = Buffer.from("checked bytes!");
  assert.equal(placeBeside(w.target, { stat: fs.lstatSync(w.source), read: () => held }), "written");
  assert.equal(copyOf(w), "checked bytes!");
});
