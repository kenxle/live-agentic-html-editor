/*
 * read-when: Changing src/server/library/review-facts.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createOwnPages } from "../../../../src/server/library/own-page.ts";
import { createReviewReader, LOG_PIECE_BYTES } from "../../../../src/server/library/review-facts.ts";
import type { ReadReview } from "../../../../src/server/library/review-facts.ts";
import { parseMeta } from "../../../../src/server/store/review-files.ts";
import type { ReadText } from "../../../../src/server/store/found-file.ts";

interface World {
  readonly dir: string;
  readonly folder: string;
  put(name: string, text: string): string;
  meta(fields: object): void;
  log(events: readonly object[]): void;
  json(pages: readonly object[], extra?: object): void;
  read(readFile?: ReadText): ReadReview;
  turns(): number;
}

function world(t: TestContext): World {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-facts-")));
  const folder = path.join(dir, "reviews", "r1");
  fs.mkdirSync(folder, { recursive: true });
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let turns = 0;
  const put = (name: string, text: string): string => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, text);
    return file;
  };
  return {
    dir,
    folder,
    put,
    meta: (fields) => {
      put("meta.json", JSON.stringify({ id: "r1", token: "t", ...fields }));
    },
    log: (events) => {
      put("events.jsonl", events.map((event) => JSON.stringify(event)).join("\n") + "\n");
    },
    json: (pages, extra = {}) => {
      put("review.json", JSON.stringify({ pages, generated_at: "2026-09-01T00:00:00.000Z", review: {}, ...extra }));
    },
    read(readFile) {
      const reader = createReviewReader({ dir, ownPages: createOwnPages(), readFile });
      const steps = reader.reading("r1", null);
      turns = 0;
      let step = steps.next();
      while (step.done !== true) {
        turns += 1;
        step = steps.next();
      }
      return step.value;
    },
    turns: () => turns
  };
}

const item = (state: string, reply?: object): object => ({ state, ...(reply === undefined ? {} : { reply }) });
const added = (id: string, seq: number, words = "hello"): object => ({
  v: 1,
  event: "item.ready",
  event_id: "e" + String(seq),
  ts: new Date(1000 * seq).toISOString(),
  review: "r1",
  seq,
  item: id,
  rev: 1,
  page_path: "/a.html",
  page_title: "A",
  record: { id, kind: "comment", state: "ready", rev: 1, page_path: "/a.html", page_title: "A", text: words }
});

function filled(...[, i]: [unknown, number]): object {
  return added("i" + String(i), i + 1, "é".repeat(400));
}

test("the counts come from review.json when the log is not newer", (t) => {
  const w = world(t);
  w.meta({ created_at: "2026-08-01T00:00:00.000Z", agent_session_id: "s1", origins: ["http://x:1", "file://", 7], notes: true });
  w.json([{ path: "/a.html", title: "A", items: [item("ready"), item("ready", { status: "handled" }), item("handled")] }], {
    review: { ended_at: "2026-09-02T00:00:00.000Z" }
  });
  const { facts, certain } = w.read();
  assert.equal(certain, true);
  assert.deepEqual(facts.summary, { title: "A", pages: [{ path: "/a.html", title: "A", count: 3 }], waiting: 1, ready: 2, total: 3, ended: true });
  assert.equal(facts.sessionId, "s1");
  assert.deepEqual(facts.origins, ["http://x:1"]);
  assert.equal(facts.notes, true);
  assert.equal(facts.lastMs, Date.parse("2026-09-01T00:00:00.000Z"));
  assert.equal(facts.countsAsOfMs, facts.lastMs);
  assert.equal(facts.unreadable, false);
});

test("a newer log is folded in place of review.json, and its last work is the review's", (t) => {
  const w = world(t);
  w.meta({});
  w.json([]);
  w.log([added("i1", 1), added("i2", 2), { v: 1, event: "page.visited", ts: new Date(9000).toISOString(), seq: 3 }]);
  fs.utimesSync(path.join(w.folder, "review.json"), new Date(0), new Date(0));
  const { facts } = w.read();
  assert.equal(facts.summary.total, 2);
  assert.equal(facts.lastMs, 2000);
  assert.equal(facts.countsAsOfMs, 2000);
  assert.equal(facts.sessionId, "legacy");
});

test("a log over 5 MiB is never read whole: review.json's counts, and since when", (t) => {
  const w = world(t);
  w.meta({});
  w.json([{ path: "/a.html", title: "A", items: [item("ready")] }]);
  const events = [added("i1", 1, "x".repeat(6 * 1024 * 1024)), added("i2", 2)];
  w.log(events);
  fs.utimesSync(path.join(w.folder, "review.json"), new Date(1500), new Date(1500));
  const { facts } = w.read();
  assert.equal(facts.summary.total, 1);
  assert.equal(facts.countsAsOfMs, 2000 < Date.parse("2026-09-01T00:00:00.000Z") ? 2000 : facts.lastMs);
  assert.equal(w.turns(), 0);
});

test("a long log is folded in pieces, giving way after each, with the facts of one go", (t) => {
  const w = world(t);
  w.meta({});
  const events = Array.from({ length: 4000 }, filled);
  w.log(events);
  const size = fs.statSync(path.join(w.folder, "events.jsonl")).size;
  assert.ok(size > 3 * LOG_PIECE_BYTES);
  fs.appendFileSync(path.join(w.folder, "events.jsonl"), "{\"event\":\"torn");
  const { facts } = w.read();
  assert.equal(facts.summary.total, 4000);
  assert.equal(facts.summary.waiting, 4000);
  assert.equal(w.turns(), Math.ceil((size + 14) / LOG_PIECE_BYTES));
});

test("a damaged or missing meta.json, and a damaged review.json, mark the review", (t) => {
  const w = world(t);
  w.json([]);
  assert.equal(w.read().facts.unreadable, true);
  w.put("meta.json", "{");
  assert.equal(w.read().facts.unreadable, true);
  w.meta({});
  assert.equal(w.read().facts.unreadable, false);
  w.put("review.json", "{\"pages\":1}");
  assert.equal(w.read().facts.unreadable, true);
});

test("a file that cannot be read just now is not damaged, and the answer says it is not certain", (t) => {
  const w = world(t);
  w.meta({});
  w.json([]);
  for (const name of ["meta.json", "review.json"]) {
    const got = w.read((file, encoding) => {
      if (file.endsWith(name)) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
      return fs.readFileSync(file, encoding);
    });
    assert.equal(got.certain, false, name);
    assert.equal(got.facts.unreadable, false, name);
  }
});

test("a state file is never read through a link", (t) => {
  const w = world(t);
  w.meta({});
  const outside = path.join(w.dir, "outside.json");
  fs.writeFileSync(outside, JSON.stringify({ pages: [{ path: "/a", title: "Stolen", items: [] }] }));
  fs.symlinkSync(outside, path.join(w.folder, "review.json"));
  const { facts } = w.read();
  assert.equal(facts.unreadable, true);
  assert.equal(facts.summary.title, null);
});

test("the first source that is there stands in for one that is gone, and an unsafe owner is legacy", (t) => {
  const w = world(t);
  const there = w.put("b.md", "# B\n");
  w.meta({ source_path: "/gone/a.md", source_paths: ["/gone/a.md", there], target_path: "/gone/a.html", agent_session_id: "../x" });
  const { facts } = w.read();
  assert.equal(facts.sourcePath, there);
  assert.equal(facts.docPath, there);
  assert.equal(facts.servedPath, "/gone/a.html");
  assert.equal(facts.sessionId, "legacy");
  assert.equal(facts.lastMs, 0);
});

test("a held meta.json is used, and the file is not read", (t) => {
  const w = world(t);
  const meta = parseMeta("r1", { id: "r1", token: "t", agent_session_id: "s9" });
  const reader = createReviewReader({
    dir: w.dir,
    ownPages: createOwnPages(),
    readFile: (file) => assert.fail("read " + file)
  });
  const step = reader.reading("r1", meta).next();
  assert.ok(step.done);
  assert.equal(step.value.facts.sessionId, "s9");
});

test("the key of a review moves when its log or review.json does, and not otherwise", (t) => {
  const w = world(t);
  const reader = createReviewReader({ dir: w.dir, ownPages: createOwnPages() });
  const empty = reader.keyOf("r1");
  w.json([]);
  const written = reader.keyOf("r1");
  assert.notEqual(written, empty);
  assert.equal(reader.keyOf("r1"), written);
  w.log([added("i1", 1)]);
  assert.notEqual(reader.keyOf("r1"), written);
});
