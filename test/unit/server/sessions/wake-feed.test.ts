/*
 * read-when: Changing src/server/sessions/wake-feed.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createWakeFeed } from "../../../../src/server/sessions/wake-feed.ts";

const AT = "2026-01-02T03:04:05.000Z";

function setup(t: TestContext): { dir: string; file: (session: string) => string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-wake-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(AT) });
  return { dir, file: (session) => path.join(dir, "agent-sessions", session, "wake.log") };
}

function contents(file: string): string {
  return fs.readFileSync(file, "utf8");
}

test("the feed is there, empty and owner-only, before any work, and is never emptied", (t) => {
  const { dir, file } = setup(t);
  const feed = createWakeFeed({ dir });
  assert.equal(feed.ensure("s_armed"), file("s_armed"));
  assert.equal(contents(file("s_armed")), "");
  assert.equal(fs.statSync(file("s_armed")).mode & 0o777, 0o600);
  fs.appendFileSync(file("s_armed"), "{}\n");
  createWakeFeed({ dir }).ensure("s_armed");
  assert.equal(contents(file("s_armed")), "{}\n");
});

test("one line per item and revision, naming the command that fetches it and nothing the reviewer wrote", (t) => {
  const { dir, file } = setup(t);
  const feed = createWakeFeed({ dir });
  const work = { session: "s_feed", review: "r_one", item: "c_1", rev: 1 };
  assert.ok(feed.appendWork({ ...work }));
  assert.equal(feed.appendWork({ ...work }), null);
  assert.ok(feed.appendWork({ ...work, rev: 2 }));
  const drain = "lahe status --session s_feed --json --quiet --state-dir " + path.resolve(dir);
  assert.equal(
    contents(file("s_feed")),
    [1, 2]
      .map((rev) => `{"at":"${AT}","kind":"work","review":"r_one","item":"c_1","rev":${String(rev)},"drain":"${drain}"}\n`)
      .join("")
  );
});

test("a revision that is not a number is written null, and counted once across a restart", (t) => {
  const { dir } = setup(t);
  const work = { session: "s_null", review: "r", item: "c_1" };
  const feed = createWakeFeed({ dir });
  assert.equal(feed.appendWork(work)?.rev, null);
  assert.equal(createWakeFeed({ dir }).appendWork({ ...work, rev: null }), null);
  assert.equal(feed.read("s_null").length, 1);
});

test("a missing session, review or item is refused", (t) => {
  const { dir } = setup(t);
  const feed = createWakeFeed({ dir });
  for (const work of [
    { session: "", review: "r", item: "c" },
    { session: "s", review: "", item: "c" },
    { session: "s", review: "r", item: "" }
  ]) {
    assert.throws(() => feed.appendWork(work), { message: "wake_feed.appendWork: session, review and item are all required" });
  }
  for (const [session, review] of [
    ["", "r"],
    ["s", ""]
  ] as const) {
    assert.throws(() => feed.appendReviewEnded(session, review), {
      message: "wake_feed.appendReviewEnded: session and review are both required"
    });
  }
});

test("what was written is known to a new process, which reads the feed once", (t) => {
  const { dir, file } = setup(t);
  const first = createWakeFeed({ dir });
  first.appendWork({ session: "s_restart", review: "r", item: "c_1", rev: 1 });
  assert.ok(first.appendReviewEnded("s_restart", "r"));

  const second = createWakeFeed({ dir });
  const reads = t.mock.method(fs, "readFileSync");
  assert.equal(second.appendWork({ session: "s_restart", review: "r", item: "c_1", rev: 1 }), null);
  assert.equal(second.appendReviewEnded("s_restart", "r"), null);
  assert.ok(second.appendReviewEnded("s_restart", "r_other"));
  assert.ok(second.appendWork({ session: "s_restart", review: "r", item: "c_2", rev: 1 }));
  assert.equal(reads.mock.calls.filter((call) => call.arguments[0] === file("s_restart")).length, 1);
});

test("takeover, close and a review ending each append a line that names no item", (t) => {
  const { dir } = setup(t);
  const feed = createWakeFeed({ dir });
  const drain = feed.appendSessionEvent("s_life", "takeover").drain;
  feed.appendSessionEvent("s_life", "closed");
  feed.appendReviewEnded("s_life", "r_done");
  assert.equal(feed.appendReviewEnded("s_life", "r_done"), null);
  assert.deepEqual(feed.read("s_life"), [
    { at: AT, kind: "takeover", drain },
    { at: AT, kind: "closed", drain },
    { at: AT, kind: "ended", review: "r_done", drain }
  ]);
});

test("the feed is appended to, never replaced, so a tail keeps its inode", (t) => {
  const { dir, file } = setup(t);
  const feed = createWakeFeed({ dir });
  feed.ensure("s_inode");
  const before = fs.statSync(file("s_inode")).ino;
  feed.appendWork({ session: "s_inode", review: "r", item: "c_1", rev: 1 });
  feed.appendSessionEvent("s_inode", "closed");
  assert.equal(fs.statSync(file("s_inode")).ino, before);
});

test("a half line is ended before the next, so the new line can be read", (t) => {
  const { dir, file } = setup(t);
  const feed = createWakeFeed({ dir });
  feed.ensure("s_torn");
  fs.appendFileSync(file("s_torn"), '{"kind":"wo');
  const before = fs.statSync(file("s_torn")).ino;
  const line = feed.appendWork({ session: "s_torn", review: "r", item: "c_1", rev: 1 });
  assert.equal(contents(file("s_torn")), '{"kind":"wo\n' + JSON.stringify(line) + "\n");
  assert.deepEqual(feed.read("s_torn"), [line]);
  assert.equal(fs.statSync(file("s_torn")).ino, before);
});

test("read gives every line that is a JSON object, and a missing feed is empty", (t) => {
  const { dir, file } = setup(t);
  const feed = createWakeFeed({ dir });
  assert.deepEqual(feed.read("s_none"), []);
  feed.ensure("s_odd");
  fs.appendFileSync(file("s_odd"), '\n  \nnot json\n[1]\n7\nnull\n{"a":1}\n');
  assert.deepEqual(feed.read("s_odd"), [{ a: 1 }]);
});

test("a line that could not be written is tried again by the next call", (t) => {
  const { dir } = setup(t);
  const feed = createWakeFeed({ dir });
  const work = { session: "s_full", review: "r", item: "c_1", rev: 1 };
  const full = t.mock.method(fs, "appendFileSync", () => {
    throw new Error("no space left on device");
  });
  assert.throws(() => feed.appendWork(work), /no space/);
  assert.throws(() => feed.appendReviewEnded("s_full", "r"), /no space/);
  full.mock.restore();
  assert.ok(feed.appendWork(work));
  assert.ok(feed.appendReviewEnded("s_full", "r"));
});
