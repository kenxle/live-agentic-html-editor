/*
 * read-when: Changing src/server/menu-bar/summary.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { CATALOG } from "../../../../src/contract/library.ts";
import type { FoldedRows, SummaryPart } from "../../../../src/server/library/listed-parts.ts";
import { createSummary } from "../../../../src/server/menu-bar/summary.ts";
import type { Summary, SummaryOptions } from "../../../../src/server/menu-bar/summary.ts";
import { partOf, rowOf, sessionOf } from "./menu-rows.ts";
import type { PartSpec } from "./menu-rows.ts";

interface World {
  readonly dir: string;
  readonly now: { ms: number };
  readonly work: { at: number };
  readonly specs: Map<string, PartSpec>;
  readonly folded: string[][];
  readonly scheduled: (() => void)[];
  listing: "ok" | "fails";
  notice: FoldedRows["notice"];
  summary(change?: Partial<SummaryOptions>): Summary;
  add(id: string, sessionId?: string): void;
  ask(id: string, atMs: number): void;
}

function world(t: TestContext): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-summary-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const specs = new Map<string, PartSpec>();
  const folded: string[][] = [];
  const scheduled: (() => void)[] = [];
  const now = { ms: Date.now() };
  const work = { at: 0 };
  const log = (id: string): string => path.join(dir, "reviews", id, "events.jsonl");
  fs.writeFileSync(
    path.join(dir, "summary.json"),
    JSON.stringify({ version: 1, seeded_at: new Date(now.ms - 3_600_000).toISOString() })
  );
  const made: World = {
    dir,
    now,
    work,
    specs,
    folded,
    scheduled,
    listing: "ok",
    notice: null,
    summary(change = {}) {
      return createSummary({
        dir,
        reader: {
          reviewIds: () => {
            if (made.listing === "fails") throw new Error("EMFILE: no listing");
            return [...specs.keys()].sort();
          },
          reviewPart: (id) => {
            const spec = specs.get(id);
            assert.ok(spec);
            return partOf(spec);
          },
          foldParts: (parts) => {
            folded.push(parts.map((part) => part.info.id).sort());
            const bySession = new Map<string, SummaryPart[]>();
            for (const part of parts) {
              bySession.set(part.info.sessionId, [...(bySession.get(part.info.sessionId) ?? []), part]);
            }
            return {
              sessions: [...bySession].map(([id, own]) => ({
                id,
                state: "ok",
                customName: null,
                rows: own.map((part) => rowOf([part]))
              })),
              notice: made.notice,
              sessionNames: {}
            };
          },
          sessionIds: () => [...new Set([...specs.values()].map((spec) => spec.sessionId ?? "s_one"))].sort(),
          sessionAt: (id) => sessionOf(id),
          sessionKey: () => "k"
        },
        reviews: { openWindowReviews: () => [], holderOf: () => null },
        version: "0.4.0",
        startedAt: "2026-10-20T08:00:00.000Z",
        libraryUrl: () => "http://library.example/catalog",
        now: () => now.ms,
        budgetMs: 30,
        workClock: () => {
          work.at += 1;
          return work.at;
        },
        schedule: (run) => scheduled.push(run),
        ...change
      });
    },
    add(id, sessionId = "s_one") {
      fs.mkdirSync(path.dirname(log(id)), { recursive: true });
      fs.writeFileSync(log(id), "");
      specs.set(id, { id, sessionId });
    },
    ask(id, atMs) {
      const item = {
        id: "itm_" + id,
        kind: "comment",
        state: "ready",
        rev: 1,
        note: "why",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/a.html"
      };
      const lines = [
        { event: "item.ready", event_id: "a_" + id, seq: 1, item: item.id, rev: 1, draft: false, record: item },
        {
          event: "reply.folded",
          event_id: "b_" + id,
          seq: 2,
          item: item.id,
          rev: 1,
          ts: new Date(atMs).toISOString(),
          accepted: true,
          state: "ready",
          reply: { status: "question", agent: "claude", text: "which?" }
        }
      ];
      fs.writeFileSync(log(id), lines.map((line) => JSON.stringify(line) + "\n").join(""));
      fs.utimesSync(log(id), new Date(atMs), new Date(atMs));
    }
  };
  return made;
}

function runScheduled(w: World): void {
  for (let n = 0; n < 1000; n += 1) {
    const run = w.scheduled.shift();
    if (run === undefined) return;
    run();
  }
}

const name = (n: number): string => "r_" + String(n).padStart(4, "0");

function many(w: World, count: number): void {
  const old = new Date(w.now.ms - 86_400_000);
  for (let n = 0; n < count; n += 1) {
    w.add(name(n));
    fs.utimesSync(path.join(w.dir, "reviews", name(n), "events.jsonl"), old, old);
  }
}

test("still_reading is true at the first poll of 200 reviews, and false once all are read", (t) => {
  const w = world(t);
  many(w, 200);
  const summary = w.summary();
  assert.equal(summary.read().still_reading, true);
  let answer = summary.read();
  for (let n = 0; n < 100 && answer.still_reading; n += 1) answer = summary.read();
  assert.equal(answer.still_reading, false);
  assert.equal(summary.pendingCount(), 0);
  assert.equal(answer.recent.more, 192);
});

test("two waiting replies in the two newest logs of 5,000 are right in the first poll", (t) => {
  const w = world(t);
  many(w, 5000);
  w.ask(name(1234), w.now.ms - 2000);
  w.ask(name(4321), w.now.ms - 1000);
  const answer = w.summary().read();
  assert.deepEqual(
    answer.waiting_on_you.documents.map((d) => d.review),
    [name(4321), name(1234)]
  );
  assert.equal(answer.still_reading, true);
});

test("what a poll did not get to goes on between other work, with no other poll", (t) => {
  const w = world(t);
  many(w, 100);
  const summary = w.summary();
  summary.read();
  assert.ok(summary.pendingCount() > 0);
  assert.equal(w.scheduled.length, 1);
  runScheduled(w);
  assert.equal(summary.pendingCount(), 0);
  w.now.ms += 1000;
  const answer = summary.read();
  assert.deepEqual([answer.still_reading, answer.recent.more, summary.lastRebuilt()], [false, 92, []]);
});

test("stop ends the work between polls", (t) => {
  const w = world(t);
  many(w, 100);
  const summary = w.summary();
  summary.read();
  const left = summary.pendingCount();
  summary.stop();
  runScheduled(w);
  assert.equal(summary.pendingCount(), left);
});

test("still_reading is true while the reviews folder cannot be listed, and the count stays", (t) => {
  const w = world(t);
  w.add("r_a");
  w.ask("r_a", w.now.ms - 1000);
  const summary = w.summary();
  assert.equal(summary.read().still_reading, false);
  w.listing = "fails";
  w.now.ms += CATALOG.POLL_MS;
  const answer = summary.read();
  assert.deepEqual([answer.still_reading, answer.waiting_on_you.count], [true, 1]);
});

test("a folder that was never listed is an error, not an empty answer", (t) => {
  const w = world(t);
  w.listing = "fails";
  assert.throws(() => w.summary().read(), /no listing/);
});

test("only the sessions whose reviews changed are folded again", (t) => {
  const w = world(t);
  w.add("r_a1", "s_a");
  w.add("r_a2", "s_a");
  w.add("r_b1", "s_b");
  const summary = w.summary();
  summary.read();
  assert.deepEqual(w.folded, [["r_a1", "r_a2", "r_b1"]]);
  w.folded.length = 0;
  w.now.ms += 1000;
  summary.read();
  assert.deepEqual(w.folded, [], "an idle poll folds nothing");
  fs.appendFileSync(path.join(w.dir, "reviews", "r_a2", "events.jsonl"), "\n");
  summary.touched("r_a2");
  w.now.ms += 1000;
  const answer = summary.read();
  assert.deepEqual(w.folded, [["r_a1", "r_a2"]]);
  assert.equal(answer.recent.items.length, 3);
});

test("a rename folds every session again", (t) => {
  const w = world(t);
  w.add("r_a", "s_a");
  w.add("r_b", "s_b");
  const summary = w.summary();
  summary.read();
  w.folded.length = 0;
  fs.writeFileSync(path.join(w.dir, "catalog.json"), "{}");
  w.now.ms += 1000;
  summary.read();
  assert.deepEqual(w.folded, [["r_a", "r_b"]]);
});

test("rows folded while the Library's names could not be read are folded again at the next beat", (t) => {
  const w = world(t);
  w.add("r_a", "s_a");
  w.notice = "PROTO_CATALOG_UNREADABLE";
  const summary = w.summary();
  summary.read();
  w.folded.length = 0;
  w.now.ms += 1000;
  summary.read();
  assert.deepEqual(w.folded, []);
  w.notice = null;
  w.now.ms += CATALOG.POLL_MS;
  summary.read();
  assert.deepEqual(w.folded, [["r_a"]]);
  w.folded.length = 0;
  w.now.ms += CATALOG.POLL_MS;
  summary.read();
  assert.deepEqual(w.folded, []);
});

test("a retired review is in no section", (t) => {
  const w = world(t);
  w.add("r_a");
  w.specs.set("r_a", { id: "r_a", retired: true });
  const answer = w.summary().read();
  assert.deepEqual([answer.recent.items, answer.sessions.open], [[], 1]);
});

test("a log that cannot be looked at for a moment keeps its waiting reply", (t) => {
  const w = world(t);
  w.add("r_a");
  w.ask("r_a", w.now.ms - 1000);
  const summary = w.summary();
  assert.equal(summary.read().waiting_on_you.count, 1);
  const log = path.join(w.dir, "reviews", "r_a", "events.jsonl");
  const real = fs.statSync;
  t.mock.method(fs, "statSync", (file: string, options?: { throwIfNoEntry?: boolean }) => {
    if (file === log) throw Object.assign(new Error("EIO: refused"), { code: "EIO" });
    return real(file, options);
  });
  summary.touched("r_a");
  w.now.ms += 1000;
  const answer = summary.read();
  assert.deepEqual([answer.waiting_on_you.count, answer.still_reading], [1, true]);
});
