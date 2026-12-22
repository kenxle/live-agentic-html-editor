/*
 * read-when: Changing src/server/store/review-writer.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { projectReview, stringifyReview } from "../../../../src/domain/review-json.ts";
import { writeReviewJson } from "../../../../src/server/store/review-writer.ts";

const review = projectReview({ id: "r1", items: [] });

function setup(t: TestContext): { dir: string; folder: string; target: string; outside: string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-writer-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, "state");
  const folder = path.join(dir, "reviews", "r1");
  return { dir, folder, target: path.join(folder, "review.json"), outside: path.join(root, "outside") };
}

function refusal(message: string): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof Error && "code" in error && "failure" in error);
    assert.equal(error.message, message);
    assert.equal(error.code, "CLI_PATH_REFUSED");
    return true;
  };
}

test("review.json is written owner-only in the review's folder, and a second write replaces it", (t) => {
  const { dir, folder, target } = setup(t);
  assert.equal(writeReviewJson(review, { dir, review: "r1" }), target);
  assert.equal(fs.readFileSync(target, "utf8"), stringifyReview(review));
  assert.equal(fs.statSync(target).mode & 0o777, 0o600);
  const first = fs.statSync(target).ino;
  writeReviewJson(review, { dir, review: "r1" });
  assert.notEqual(fs.statSync(target).ino, first);
  assert.deepEqual(fs.readdirSync(folder), ["review.json"]);
});

test("the text goes to a fresh random name that must be free, and is not forced to the disk", (t) => {
  const { dir, folder, target } = setup(t);
  const opens = t.mock.method(fs, "openSync");
  const renames = t.mock.method(fs, "renameSync");
  const syncs = t.mock.method(fs, "fsyncSync");
  writeReviewJson(review, { dir, review: "r1" });
  writeReviewJson(review, { dir, review: "r1" });
  const temps = renames.mock.calls.map((call) => String(call.arguments[0]));
  assert.equal(new Set(temps).size, 2);
  for (const temp of temps) {
    assert.equal(path.dirname(temp), folder);
    assert.match(path.basename(temp), /^\.review\.json\.[0-9a-f]{12}\.tmp$/);
    assert.ok(opens.mock.calls.some((call) => call.arguments[0] === temp && call.arguments[1] === "wx"));
  }
  assert.equal(renames.mock.calls[0]?.arguments[1], target);
  assert.equal(syncs.mock.callCount(), 0);
});

test("a symlink where review.json goes is refused, and nothing is written through it or beside it", (t) => {
  const { dir, folder, target, outside } = setup(t);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(outside, "{}");
  fs.symlinkSync(outside, target);
  assert.throws(
    () => writeReviewJson(review, { dir, review: "r1" }),
    refusal("the destination exists and is a symlink: " + target)
  );
  assert.equal(fs.readFileSync(outside, "utf8"), "{}");
  assert.deepEqual(fs.readdirSync(folder), ["review.json"]);
});

test("anything that is not a plain file where review.json goes is refused", (t) => {
  const { dir, folder, target } = setup(t);
  fs.mkdirSync(target, { recursive: true });
  assert.throws(
    () => writeReviewJson(review, { dir, review: "r1" }),
    refusal("the destination exists and is not a regular file: " + target)
  );
  assert.deepEqual(fs.readdirSync(folder), ["review.json"]);
});

test("a review folder that is a symlink is refused", (t) => {
  const { dir, folder, outside } = setup(t);
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, folder);
  assert.throws(() => writeReviewJson(review, { dir, review: "r1" }), /refusing to follow a symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("a write or rename that fails leaves the old review.json and no temp file", (t) => {
  for (const method of ["writeFileSync", "renameSync"] as const) {
    const { dir, folder, target } = setup(t);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(target, "old");
    const full = t.mock.method(fs, method, () => {
      throw new Error("no space left on device");
    });
    assert.throws(() => writeReviewJson(review, { dir, review: "r1" }), /no space/, method);
    full.mock.restore();
    assert.equal(fs.readFileSync(target, "utf8"), "old", method);
    assert.deepEqual(fs.readdirSync(folder), ["review.json"], method);
  }
});
