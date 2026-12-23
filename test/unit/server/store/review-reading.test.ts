/*
 * read-when: Changing src/server/store/review-reading.ts or review-record.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../src/contract/safe-id.ts";
import type { LoggedEvent } from "../../../../src/contract/events.ts";
import { keepDamaged, readReview, reviewFromLog } from "../../../../src/server/store/review-reading.ts";
import { mintReviewId, mintToken, reviewOf, targetPathsOf } from "../../../../src/server/store/review-record.ts";

function safe(id: string): SafeId {
  assert.ok(isSafeId(id));
  return id;
}

const ID = safe("r1");
const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const WHOLE = JSON.stringify({ id: "r1", token: "tok", origins: ["null"], agent_session_id: "s1" }) + "\n";

function folder(t: TestContext): { dir: string; meta: string; events: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reading-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const review = path.join(dir, "reviews", "r1");
  fs.mkdirSync(review, { recursive: true, mode: 0o700 });
  return { dir, meta: path.join(review, "meta.json"), events: path.join(review, "events.jsonl") };
}

function aged(file: string, seconds: number): void {
  fs.writeFileSync(file, "{}\n");
  const at = new Date(NOW - seconds * 1000);
  fs.utimesSync(file, at, at);
}

function failing(t: TestContext, name: "readFileSync" | "statSync", file: string, code: string): void {
  const real = fs[name];
  t.mock.method(fs, name, (...args: unknown[]) => {
    if (args[0] === file) throw Object.assign(new Error(code + ": not now"), { code });
    const result: unknown = Reflect.apply(real, fs, args);
    return result;
  });
}

test("a meta.json with a token is read, with today's answer for each missing field", (t) => {
  const { dir, meta } = folder(t);
  fs.writeFileSync(meta, JSON.stringify({ id: "other", token: "tok" }));
  const found = readReview(dir, ID, NOW);
  assert.ok(found.state === "read");
  assert.equal(found.review.id, "r1", "the folder names the review");
  assert.deepEqual(found.review.origins, []);
  assert.deepEqual(found.review.target_paths, []);
  assert.equal(found.review.target_path, null);
  assert.equal(found.review.source_path, null);
  assert.equal(found.review.agent_session_id, "legacy");
  assert.equal(found.review.only_recorded_pages, false);
  assert.equal(found.review.notes, false);
  assert.equal(found.review.served_at, null);
  assert.equal(found.review.retired_at, undefined);
  assert.ok(Object.isFrozen(found.review));
});

for (const code of ["EMFILE", "EACCES", "EIO"]) {
  test("a meta.json that cannot be read (" + code + ") is unreadable, never damaged, and its bytes stay", (t) => {
    const { dir, meta } = folder(t);
    fs.writeFileSync(meta, WHOLE);
    failing(t, "readFileSync", meta, code);
    const found = readReview(dir, ID, NOW);
    assert.ok(found.state === "unreadable");
    assert.ok(found.why.includes(code));
    t.mock.restoreAll();
    assert.equal(fs.readFileSync(meta, "utf8"), WHOLE);
  });
}

test("half a file, a file that is no object, and a file with no token are damaged", (t) => {
  const { dir, meta } = folder(t);
  for (const text of [WHOLE.slice(0, 20), "[]", "null", JSON.stringify({ id: "r1" }), JSON.stringify({ token: "" })]) {
    fs.writeFileSync(meta, text);
    assert.equal(readReview(dir, ID, NOW).state, "damaged", text);
    assert.equal(fs.readFileSync(meta, "utf8"), text);
  }
});

test("a folder with no meta.json and no log is being made", (t) => {
  const { dir } = folder(t);
  assert.equal(readReview(dir, ID, NOW).state, "none");
});

test("no meta.json beside a log written to in the last minute is being made", (t) => {
  const { dir, events } = folder(t);
  aged(events, 59);
  assert.equal(readReview(dir, ID, NOW).state, "none");
});

test("no meta.json beside a log dated ahead of the clock is a review whose meta.json is gone", (t) => {
  const { dir, events } = folder(t);
  aged(events, -3600);
  assert.equal(readReview(dir, ID, NOW).state, "damaged");
  aged(events, -1);
  assert.equal(readReview(dir, ID, NOW).state, "none", "written in this moment, by a clock a little ahead");
});

test("a damaged meta.json is reported without a word of what is in it", (t) => {
  const { dir, meta } = folder(t);
  fs.writeFileSync(meta, '{"id":"r1","token":a123456789abcdef0123456789abcdef}');
  const found = readReview(dir, ID, NOW);
  assert.ok(found.state === "damaged");
  assert.equal(found.why, "its meta.json is corrupt");
});

test("no meta.json beside an older log is a review whose meta.json is gone", (t) => {
  const { dir, events } = folder(t);
  aged(events, 61);
  const found = readReview(dir, ID, NOW);
  assert.ok(found.state === "damaged" && found.why === "its meta.json is missing");
});

test("a log that cannot be looked at, beside no meta.json, is unreadable", (t) => {
  const { dir, events } = folder(t);
  aged(events, 61);
  failing(t, "statSync", events, "EIO");
  assert.equal(readReview(dir, ID, NOW).state, "unreadable");
});

test("a link where meta.json should be is not followed", (t) => {
  const { dir, meta } = folder(t);
  const elsewhere = path.join(dir, "elsewhere.json");
  fs.writeFileSync(elsewhere, WHOLE);
  fs.symlinkSync(elsewhere, meta);
  assert.equal(readReview(dir, ID, NOW).state, "unreadable");
});

test("the log gives the token, the session, the origins in order, the notes mark and the time", () => {
  const events: LoggedEvent[] = [
    { event: "review.created", event_id: "a", ts: "2026-12-01T00:00:00.000Z", token: "tok", agent_session_id: "legacy", notes: true },
    { event: "origin.registered", event_id: "b", origin: "http://127.0.0.1:1" },
    { event: "origin.registered", event_id: "c", payload: { origin: "null" } },
    { event: "origin.removed", event_id: "d", origin: "http://127.0.0.1:1" },
    { event: "origin.registered", event_id: "e", origin: "http://127.0.0.1:1" },
    { event: "origin.registered", event_id: "f", origin: "null" },
    { event: "review.adopted", event_id: "g", agent_session_id: "s2" }
  ];
  const review = reviewFromLog(ID, events);
  assert.ok(review !== null);
  assert.equal(review.token, "tok");
  assert.equal(review.agent_session_id, "s2");
  assert.deepEqual(review.origins, ["null", "http://127.0.0.1:1"]);
  assert.equal(review.notes, true, "D12: the notes mark comes back");
  assert.equal(review.created_at, "2026-12-01T00:00:00.000Z");
  assert.equal(review.only_recorded_pages, false);
  assert.deepEqual(review.target_paths, []);
});

test("a log with no token makes no review", () => {
  assert.equal(reviewFromLog(ID, [{ event: "review.created", event_id: "a" }]), null);
  assert.equal(reviewFromLog(ID, [{ event: "origin.registered", event_id: "b", origin: "null" }]), null);
});

test("the damaged bytes are kept beside the file, owner-only; no file is nothing to keep", (t) => {
  const { dir, meta } = folder(t);
  keepDamaged(dir, ID);
  assert.equal(fs.existsSync(meta + ".damaged"), false);
  fs.writeFileSync(meta, "{ half");
  keepDamaged(dir, ID);
  assert.equal(fs.readFileSync(meta + ".damaged", "utf8"), "{ half");
  assert.equal(fs.statSync(meta + ".damaged").mode & 0o777, 0o600);
});

test("bytes that cannot be kept throw, so nothing is written over them", (t) => {
  const { dir, meta } = folder(t);
  fs.writeFileSync(meta, "{ half");
  fs.mkdirSync(meta + ".damaged");
  assert.throws(() => {
    keepDamaged(dir, ID);
  });
});

test("a token is 64 hex characters, an id is r and 12, and no two are alike", () => {
  assert.match(mintToken(), /^[0-9a-f]{64}$/);
  assert.match(mintReviewId(), /^r[0-9a-f]{12}$/);
  assert.notEqual(mintToken(), mintToken());
  assert.notEqual(mintReviewId(), mintReviewId());
});

test("every recorded page, the scalar one too", () => {
  const review = reviewOf(ID, { id: "r1", token: "t", target_path: "/b", target_paths: ["/a"] });
  assert.deepEqual(targetPathsOf(review), ["/a", "/b"]);
});
