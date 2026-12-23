/*
 * read-when: Changing src/server/store/review-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  hold,
  isHeld,
  metaOf,
  parseMeta,
  read,
  RECHECK,
  release,
  tick,
  TICK_REVIEWS,
  worldOf,
  wrote,
  WRITES_FILE
} from "../../../../src/server/store/review-files.ts";

function stateFolder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-meta-"));
  fs.mkdirSync(path.join(dir, "reviews"));
  t.after(() => {
    release(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function metaFile(dir: string, id: string): string {
  return path.join(dir, "reviews", id, "meta.json");
}

function put(dir: string, id: string, meta: unknown): void {
  fs.mkdirSync(path.dirname(metaFile(dir, id)), { recursive: true });
  fs.writeFileSync(metaFile(dir, id), JSON.stringify(meta));
}

function tokens(dir: string): string[] {
  return read(dir).map((one) => one.id + ":" + one.meta.token);
}

test("a review with no readable meta.json or no token is not answered", (t) => {
  const dir = stateFolder(t);
  put(dir, "ok", { token: "t1" });
  put(dir, "no-token", { name: "x" });
  put(dir, "list", ["token"]);
  fs.mkdirSync(path.join(dir, "reviews", "broken"));
  fs.writeFileSync(metaFile(dir, "broken"), "{");
  fs.mkdirSync(path.join(dir, "reviews", "empty"));
  assert.deepEqual(tokens(dir), ["ok:t1"]);
  assert.equal(metaOf(dir, "no-token"), null);
});

test("the object handed out is frozen and carries the folder's name unless the file has an id", (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "t", name: "A" });
  put(dir, "b", { token: "t", id: "mine" });
  const [a, b] = read(dir);
  assert.ok(Object.isFrozen(a?.meta));
  assert.equal(a?.meta.id, "a");
  assert.equal(b?.meta.id, "mine");
  assert.equal(parseMeta("a", null), null);
  assert.ok(Object.isFrozen(parseMeta("a", { token: "t" })));
});

test("without hold every ask reads the disk", (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "one" });
  assert.equal(isHeld(dir), false);
  assert.deepEqual(tokens(dir), ["a:one"]);
  put(dir, "a", { token: "second" });
  assert.deepEqual(tokens(dir), ["a:second"]);
});

test("while held each meta.json is read once, and a write by this process is seen on the next ask", async (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "one" });
  for (let i = 0; i < RECHECK * 2; i += 1) put(dir, "z" + String(100 + i), { token: "z" });
  hold(dir);
  assert.equal(isHeld(dir), true);
  assert.equal(metaOf(dir, "a")?.token, "one");
  await nextTurn();
  read(dir);
  put(dir, "a", { token: "changed" });
  assert.equal(metaOf(dir, "a")?.token, "one", "kept until something says it changed");
  wrote(dir, "a");
  assert.equal(metaOf(dir, "a")?.token, "changed");
});

test("another process's write is seen through meta-writes.log, and a half line waits", async (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "one" });
  for (let i = 0; i < RECHECK * 2; i += 1) put(dir, "z" + String(100 + i), { token: "z" });
  hold(dir);
  read(dir);
  await nextTurn();
  read(dir);
  put(dir, "a", { token: "changed" });
  const log = path.join(dir, WRITES_FILE);
  fs.appendFileSync(log, "a");
  assert.equal(metaOf(dir, "a")?.token, "one");
  fs.appendFileSync(log, "\n");
  assert.equal(metaOf(dir, "a")?.token, "changed");
});

test("wrote with no holder adds the id to meta-writes.log", (t) => {
  const dir = stateFolder(t);
  wrote(dir, "a");
  assert.equal(fs.readFileSync(path.join(dir, WRITES_FILE), "utf8"), "a\n");
});

test("a review folder that comes or goes is seen on the next ask", (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "one" });
  hold(dir);
  assert.deepEqual(tokens(dir), ["a:one"]);
  put(dir, "b", { token: "two" });
  assert.deepEqual(tokens(dir), ["a:one", "b:two"]);
  fs.rmSync(path.join(dir, "reviews", "a"), { recursive: true });
  assert.deepEqual(tokens(dir), ["b:two"]);
});

test("a meta.json that could not be opened for a moment is read again at the next ask", (t) => {
  const dir = stateFolder(t);
  put(dir, "a", { token: "one" });
  hold(dir);
  const noHandles = t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
  });
  assert.deepEqual(tokens(dir), []);
  noHandles.mock.restore();
  wrote(dir, "a");
  assert.deepEqual(tokens(dir), ["a:one"]);
});

test("a change nobody announced is found by looking at reviews in turn, once per turn", async (t) => {
  const dir = stateFolder(t);
  const count = RECHECK + 8;
  for (let i = 0; i < count; i += 1) put(dir, "r" + String(100 + i), { token: "one" });
  hold(dir);
  read(dir);
  const last = "r" + String(100 + count - 1);
  put(dir, last, { token: "by hand" });
  await nextTurn();
  assert.equal(metaOf(dir, last)?.token, "one", "the first turn looks at the first reviews");
  assert.equal(metaOf(dir, last)?.token, "one", "one turn looks once");
  await nextTurn();
  assert.equal(metaOf(dir, last)?.token, "by hand");
});

test("tick looks at the timer's share of reviews", async (t) => {
  const dir = stateFolder(t);
  const count = TICK_REVIEWS;
  for (let i = 0; i < count; i += 1) put(dir, "r" + String(1000 + i), { token: "one" });
  hold(dir);
  read(dir);
  const last = "r" + String(1000 + count - 1);
  put(dir, last, { token: "by hand" });
  await tick(dir);
  assert.equal(worldOf(dir).held(last)?.token, "by hand");
});

test("filling looks at every review, stopping after each count", (t) => {
  const dir = stateFolder(t);
  for (let i = 0; i < 5; i += 1) put(dir, "r" + String(i), { token: "t" });
  const world = worldOf(dir);
  let stops = 0;
  const steps = world.filling(2);
  while (steps.next().done !== true) stops += 1;
  assert.equal(stops, 2);
  assert.equal(world.held("r4")?.token, "t");
});
