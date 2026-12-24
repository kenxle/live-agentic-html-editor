/*
 * read-when: Changing src/server/store/projector.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { EVENT, EVENT_FIELD, newEvent } from "../../../../src/contract/events.ts";
import type { EventType } from "../../../../src/contract/events.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import { KIND, STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { newItem } from "../../../../src/domain/item-revisions.ts";
import { stringifyReview } from "../../../../src/domain/review-json.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import type { EventLog } from "../../../../src/server/store/event-log.ts";
import { WATCH_KEEP_MS, createProjector } from "../../../../src/server/store/projector.ts";
import type { Projector, ProjectorOptions } from "../../../../src/server/store/projector.ts";
import { project } from "../../../../src/server/store/review-projection.ts";
import { writeReviewJson } from "../../../../src/server/store/review-writer.ts";
import {
  ensureReviewDir,
  eventsPath,
  serverLogPath,
  replyFilePath,
  reviewJsonPath
} from "../../../../src/server/store/state-dir.ts";

const FIXTURE_DIR = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "logs");

interface World {
  readonly dir: string;
  readonly log: EventLog;
  projector(options?: Partial<ProjectorOptions>): Projector;
  post(review: string, item: Item, type?: EventType): Item;
  reply(review: string, item: string): void;
  has(review: string): boolean;
  file(review: string): string;
  states(review: string): unknown[];
  notes(review: string): unknown[];
}

let counter = 0;

function parsedItems(text: string): Record<string, unknown>[] {
  const json: unknown = JSON.parse(text);
  assert.ok(isJsonObject(json) && Array.isArray(json["pages"]));
  const pages: readonly unknown[] = json["pages"];
  return pages.flatMap((page) => {
    assert.ok(isJsonObject(page) && Array.isArray(page["items"]));
    const items: readonly unknown[] = page["items"];
    return items.filter((item) => isJsonObject(item));
  });
}

function itemOf(id: string, overrides: Partial<Parameters<typeof newItem>[0]> = {}): Item {
  return newItem({
    id,
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "the reviewer's own words",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    page_title: "Page",
    page_seq: 1,
    ...overrides
  });
}

function world(t: TestContext, ...reviews: string[]): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-projector-"));
  const made: Projector[] = [];
  t.after(() => {
    for (const one of made) one.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const log = createEventLog({ dir });
  const post = (review: string, item: Item, type: EventType = EVENT.ITEM_READY): Item => {
    assert.ok(isSafeId(review));
    counter += 1;
    log.append(review, [
      newEvent({
        event: type,
        event_id: "evt_p_" + String(counter),
        review,
        item: item.id,
        rev: item.rev,
        page_path: item.page_path,
        page_title: item.page_title,
        page_seq: item.page_seq,
        payload: { draft: item.state === STATE.DRAFT, record: { ...item } }
      })
    ]);
    return item;
  };
  for (const review of reviews) {
    ensureReviewDir(dir, review);
    post(review, itemOf("itm_one", { note: "item in " + review }));
  }
  const file = (review: string): string => reviewJsonPath(dir, review);
  return {
    dir,
    log,
    projector(options) {
      const projector = createProjector({ dir, log, ...options });
      made.push(projector);
      return projector;
    },
    post,
    reply(review, item) {
      fs.appendFileSync(
        replyFilePath(dir, review, "replies-claude.jsonl"),
        JSON.stringify({ item, rev: 1, status: "handled", agent: "claude" }) + "\n",
        { mode: 0o600 }
      );
    },
    has: (review) => fs.existsSync(file(review)),
    file,
    states: (review) => parsedItems(fs.readFileSync(file(review), "utf8")).map((item) => item["state"]),
    notes: (review) => parsedItems(fs.readFileSync(file(review), "utf8")).map((item) => item["note"])
  };
}

function diskFull(): Error {
  return Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
}

function failWrites(t: TestContext, method: "appendFileSync" | "renameSync", part: string): () => void {
  const real = { appendFileSync: fs.appendFileSync, renameSync: fs.renameSync };
  const mocked =
    method === "appendFileSync"
      ? t.mock.method(fs, "appendFileSync", (...args: Parameters<typeof fs.appendFileSync>) => {
          if (typeof args[0] === "string" && args[0].includes(part)) throw diskFull();
          real.appendFileSync(...args);
        })
      : t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
          if (typeof to === "string" && to.includes(part)) throw diskFull();
          real.renameSync(from, to);
        });
  return () => {
    mocked.mock.restore();
  };
}

test("the projector writes the file whenever the log moves, and not otherwise", (t) => {
  const w = world(t);
  ensureReviewDir(w.dir, "r_new");
  const projector = w.projector();
  projector.watch("r_new");
  assert.ok(w.has("r_new"), "the file exists as soon as the review is watched");
  assert.deepEqual(w.states("r_new"), []);
  const writes = projector.counters.writes;
  projector.tick();
  assert.equal(projector.counters.writes, writes, "a tick with nothing new writes nothing");
  w.post("r_new", itemOf("itm_tick"));
  projector.tick();
  assert.equal(projector.counters.writes, writes + 1);
  assert.deepEqual(w.states("r_new"), ["ready"]);
});

test("the projector folds a reply file it finds, and the file says the item is handled", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector();
  projector.watch("r_a");
  w.reply("r_a", "itm_one");
  projector.tick();
  assert.deepEqual(w.states("r_a"), ["handled"]);
});

test("a helper that starts with 50 reviews on disk rebuilds none of them", (t) => {
  const ids = Array.from(Array(50).keys(), (i) => "rlazy" + String(100000000000 + i));
  const w = world(t, ...ids);
  const projector = w.projector();
  projector.start();
  projector.tick();
  assert.equal(ids.filter((id) => w.has(id)).length, 0);
  assert.equal(projector.counters.writes, 0);
  assert.deepEqual(projector.watching(), []);
  projector.watch("rlazy100000000007");
  assert.deepEqual(ids.filter((id) => w.has(id)), ["rlazy100000000007"]);
});

test("a review nobody asked about is left exactly as its last rebuild wrote it", (t) => {
  const w = world(t, "r_a", "r_b");
  const projector = w.projector();
  projector.watch("r_a");
  const before = fs.readFileSync(w.file("r_a"), "utf8");
  w.post("r_b", itemOf("itm_late"));
  projector.tick();
  assert.equal(w.has("r_b"), false);
  assert.equal(fs.readFileSync(w.file("r_a"), "utf8"), before);
});

test("after the first rebuild, a tick never reads the log from the top again", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector();
  projector.watch("r_a");
  const read = t.mock.method(fs, "readFileSync");
  for (let i = 0; i < 5; i += 1) {
    w.post("r_a", itemOf("itm_more_" + String(i)));
    projector.tickReview("r_a");
  }
  assert.equal(read.mock.calls.filter((call) => call.arguments[0] === eventsPath(w.dir, "r_a")).length, 0);
  assert.equal(w.notes("r_a").length, 6);
});

test("a reply appended to a review with no page polling is folded and lands in review.json", (t) => {
  const w = world(t, "r_a");
  w.reply("r_a", "itm_one");
  const projector = w.projector();
  projector.start(["r_a"]);
  projector.tickReview("r_a");
  assert.deepEqual(w.states("r_a"), ["handled"]);
});

for (const file of ["r28b63eabad87.events.jsonl", "r0fce850a67da.events.jsonl", "ra34b8e0e4d5a.events.jsonl"]) {
  test("written in byte chunks that cut mid-line, " + file + " still lands on the full rebuild's bytes", (t) => {
    const raw = fs.readFileSync(path.join(FIXTURE_DIR, file));
    const review = file.replace(".events.jsonl", "");
    const w = world(t);
    const other = world(t);
    ensureReviewDir(w.dir, review);
    fs.writeFileSync(eventsPath(w.dir, review), "", { mode: 0o600 });
    const projector = w.projector();
    projector.watch(review);
    const pinned = (text: string): string => text.replace(/"generated_at": "[^"]*"/, '"generated_at": "pinned"');
    const step = Math.ceil(raw.length / 11);
    let torn = 0;
    for (let at = 0; at < raw.length; at += step) {
      fs.appendFileSync(eventsPath(w.dir, review), raw.subarray(at, at + step));
      if (at + step < raw.length && raw[at + step - 1] !== 0x0a) torn += 1;
      projector.tickReview(review);
      const whole = createEventLog({ dir: other.dir });
      ensureReviewDir(other.dir, review);
      fs.copyFileSync(eventsPath(w.dir, review), eventsPath(other.dir, review));
      const written = writeReviewJson(project(review, whole.read(review)), { dir: other.dir, review });
      assert.equal(pinned(fs.readFileSync(w.file(review), "utf8")), pinned(fs.readFileSync(written, "utf8")), "after " + String(at));
    }
    assert.ok(torn > 0, "at least one write stopped in the middle of a line");
  });
}

function skipWorld(t: TestContext): { readonly w: World; readonly projector: Projector; readonly read: () => { bytes: string; mtimeMs: number } } {
  const w = world(t, "r_skip");
  const projector = w.projector();
  projector.watch("r_skip");
  const past = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(w.file("r_skip"), past, past);
  return {
    w,
    projector,
    read: () => ({ bytes: fs.readFileSync(w.file("r_skip"), "utf8"), mtimeMs: fs.statSync(w.file("r_skip")).mtimeMs })
  };
}

test("a draft-only event leaves review.json's bytes and modified time untouched", (t) => {
  const { w, projector, read } = skipWorld(t);
  const before = read();
  const writes = projector.counters.writes;
  const draft = itemOf("itm_draft", { state: STATE.DRAFT, note: "half a thou" });
  w.post("r_skip", draft, EVENT.ITEM_CREATED);
  projector.tickReview("r_skip");
  w.post("r_skip", { ...draft, note: "half a thought" }, EVENT.ITEM_CONTENT);
  assert.equal(projector.tickReview("r_skip").wrote, false);
  assert.equal(projector.counters.writes, writes);
  assert.deepEqual(read(), before);
});

test("a ready event rewrites review.json", (t) => {
  const { w, projector, read } = skipWorld(t);
  const before = read();
  w.post("r_skip", itemOf("itm_second", { note: "now it is ready" }));
  assert.equal(projector.tickReview("r_skip").wrote, true);
  assert.notEqual(read().mtimeMs, before.mtimeMs);
  assert.ok(read().bytes.includes("now it is ready"));
});

test("a reply rewrites review.json", (t) => {
  const { w, projector, read } = skipWorld(t);
  const before = read();
  w.reply("r_skip", "itm_one");
  assert.equal(projector.tickReview("r_skip").wrote, true);
  assert.notEqual(read().mtimeMs, before.mtimeMs);
  assert.deepEqual(w.states("r_skip"), ["handled"]);
});

test("a helper that just started writes review.json once even when the bytes already on disk match", (t) => {
  const { w, projector, read } = skipWorld(t);
  projector.stop();
  const before = read();
  const fresh = w.projector();
  fresh.watch("r_skip");
  assert.equal(fresh.counters.writes, 1);
  assert.notEqual(read().mtimeMs, before.mtimeMs);
});

test("a review.json someone deleted is written again on the next draft save", (t) => {
  const { w, projector } = skipWorld(t);
  fs.unlinkSync(w.file("r_skip"));
  w.post("r_skip", itemOf("itm_draft2", { state: STATE.DRAFT }), EVENT.ITEM_CREATED);
  assert.equal(projector.tickReview("r_skip").wrote, true);
  assert.ok(w.has("r_skip"));
});

test("a review nobody has asked about for the whole keep time leaves, and any ask starts the time again", (t) => {
  const w = world(t, "r_a", "r_b");
  let clock = 1000;
  const projector = w.projector({ now: () => clock });
  projector.tickReview("r_a");
  projector.tickReview("r_b");
  clock += WATCH_KEEP_MS - 1;
  projector.tickReview("r_b");
  projector.tick();
  assert.deepEqual([...projector.watching()].sort(), ["r_a", "r_b"]);
  clock += 1;
  projector.tick();
  assert.deepEqual(projector.watching(), ["r_b"]);
});

test("a review somebody still has open is kept however long it is since the last ask", (t) => {
  const w = world(t, "r_a", "r_b");
  let clock = 1000;
  const open = new Set(["r_a"]);
  const projector = w.projector({ now: () => clock, wanted: (id) => open.has(id) });
  projector.tickReview("r_a");
  projector.tickReview("r_b");
  clock += WATCH_KEEP_MS * 3;
  projector.tick();
  assert.deepEqual(projector.watching(), ["r_a"]);
  open.clear();
  clock += WATCH_KEEP_MS;
  projector.tick();
  assert.deepEqual(projector.watching(), []);
});

test("one review that cannot be asked about is kept, and the others are still looked at and let go", (t) => {
  const w = world(t, "r_a", "r_b", "r_c");
  let clock = 1000;
  const projector = w.projector({
    now: () => clock,
    wanted: (id) => {
      if (id === "r_a") throw new Error("no file handles");
      return id === "r_b";
    }
  });
  for (const id of ["r_a", "r_b", "r_c"]) projector.watch(id);
  w.reply("r_b", "itm_one");
  clock += WATCH_KEEP_MS;
  projector.tick();
  projector.tick();
  assert.deepEqual([...projector.watching()].sort(), ["r_a", "r_b"]);
  assert.deepEqual(w.states("r_b"), ["handled"]);
  const said = fs.readFileSync(serverLogPath(w.dir), "utf8").split("\n");
  assert.equal(said.filter((line) => line.includes("r_a") && line.includes("no file handles")).length, 1);
});

test("three reviews on the timer, the second one's log cannot be written: the others are written and it is said once", (t) => {
  const w = world(t, "r_a", "r_b", "r_c");
  const projector = w.projector();
  for (const id of ["r_a", "r_b", "r_c"]) projector.watch(id);
  for (const id of ["r_a", "r_b", "r_c"]) w.reply(id, "itm_one");
  const said = (): number =>
    fs.readFileSync(serverLogPath(w.dir), "utf8").split("\n").filter((line) => line.includes("r_b: could not be read or written")).length;
  let room = failWrites(t, "appendFileSync", path.join("r_b", "events.jsonl"));
  for (let i = 0; i < 10; i += 1) projector.tick();
  assert.deepEqual(["r_a", "r_b", "r_c"].map((id) => w.states(id)), [["handled"], ["ready"], ["handled"]]);
  assert.equal(said(), 1);
  room();
  projector.tick();
  assert.deepEqual(w.states("r_b"), ["handled"]);
  fs.appendFileSync(replyFilePath(w.dir, "r_b", "replies-claude.jsonl"), "{\n");
  room = failWrites(t, "appendFileSync", path.join("r_b", "events.jsonl"));
  projector.tick();
  room();
  assert.equal(said(), 2, "a later failure is said again");
});

test("review.json cannot be written: tickReview answers with the accepted replies, and the next look writes the file", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector();
  projector.watch("r_a");
  w.reply("r_a", "itm_one");
  const room = failWrites(t, "renameSync", "review.json");
  const tick = projector.tickReview("r_a");
  assert.equal(tick.wrote, false);
  assert.equal(tick.summary?.accepted.length, 1);
  assert.equal(projector.currentProjection("r_a").projection.counts.handled, 1);
  assert.deepEqual(w.states("r_a"), ["ready"]);
  room();
  assert.equal(projector.tickReview("r_a").wrote, true);
  assert.deepEqual(w.states("r_a"), ["handled"]);
});

test("tickReview throws only for an unsafe review id", (t) => {
  const projector = world(t).projector();
  assert.throws(() => projector.tickReview("../up"), /review ids are path components/);
  assert.deepEqual(projector.watching(), []);
});

test("readOnce and foldOnce look without putting a review on the timer", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector();
  w.reply("r_a", "itm_one");
  assert.equal(projector.readOnce("r_a").projection.counts.handled, 1);
  assert.equal(projector.foldOnce("r_a").summary?.accepted.length, 0);
  assert.deepEqual(projector.watching(), []);
});

test("currentProjection is the object the file holds, with the drafts counted beside it", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector();
  w.post("r_a", itemOf("itm_draft", { state: STATE.DRAFT }), EVENT.ITEM_CREATED);
  projector.tickReview("r_a");
  const current = projector.currentProjection("r_a");
  assert.equal(current.draft_count, 1);
  assert.equal(projector.currentItems("r_a").length, 2);
  const unstamped = (text: string): string => text.replace(/"generated_at": "[^"]*"/, "");
  assert.equal(unstamped(stringifyReview(current.projection)), unstamped(fs.readFileSync(w.file("r_a"), "utf8")));
});

test("awaitsAnswer is true for unanswered work at that revision, and for nothing else", (t) => {
  const w = world(t, "r_a");
  const projector = w.projector({ handledCheck: { pageShows: (review, item) => !(review === "r_a" && item.id === "itm_held") } });
  for (const id of ["itm_held", "itm_answered", "itm_closed"]) w.post("r_a", itemOf(id));
  w.post("r_a", itemOf("itm_draft", { state: STATE.DRAFT }), EVENT.ITEM_CREATED);
  w.reply("r_a", "itm_held");
  w.reply("r_a", "itm_answered");
  w.log.append("r_a", [{ event: EVENT.ITEM_CLOSED, event_id: "evt_close", [EVENT_FIELD.ITEM]: "itm_closed", rev: 1 }]);
  projector.tickReview("r_a");
  const held = parsedItems(fs.readFileSync(w.file("r_a"), "utf8")).find((item) => item["id"] === "itm_held");
  assert.equal(held?.["handled_not_on_page"], true, "review.json says so to the agent");
  assert.equal(held["state"], "ready");
  const awaits = (item: string, rev: number | null = 1): boolean => projector.awaitsAnswer("r_a")(item, rev);
  assert.equal(awaits("itm_one"), true, "ready and unanswered");
  assert.equal(awaits("itm_held"), true, "answered and held");
  assert.equal(awaits("itm_answered"), false);
  assert.equal(awaits("itm_one", 2), false, "another revision");
  assert.equal(awaits("itm_one", null), false);
  assert.equal(awaits("itm_draft"), false);
  assert.equal(awaits("itm_closed"), false);
  assert.equal(awaits("itm_nobody"), false);
});

test("a page whose drawing was given up once is waited for again the next time", async (t) => {
  const w = world(t, "r_wait");
  let ready: Promise<void> | null = Promise.reject(new Error("the drawing was given up"));
  const projector = w.projector({
    handledCheck: {
      pageShows: () => {
        if (ready !== null) throw Object.assign(new Error("not drawn yet"), { pending: true, ready });
        return true;
      }
    }
  });
  w.reply("r_wait", "itm_one");
  projector.foldOnce("r_wait");
  await new Promise(setImmediate);
  let drawn = (): void => undefined;
  ready = new Promise((resolve) => {
    drawn = resolve;
  });
  projector.foldOnce("r_wait");
  ready = null;
  drawn();
  await new Promise(setImmediate);
  assert.equal(projector.currentItems("r_wait")[0]?.state, STATE.HANDLED);
});
