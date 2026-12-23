/*
 * read-when: Changing src/server/menu-bar/unread.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { EVENT, newEvent } from "../../../../src/contract/events.ts";
import type { EventType } from "../../../../src/contract/events.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { KIND, STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { Unread } from "../../../../src/server/library/listed-parts.ts";
import { createUnreadReplies, FOLD_KEPT_MS, LOG_PIECE_BYTES } from "../../../../src/server/menu-bar/unread.ts";
import type { UnreadReplies } from "../../../../src/server/menu-bar/unread.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { eventsPath } from "../../../../src/server/store/state-dir.ts";
import { newItem } from "../../../../src/domain/item-revisions.ts";
import { replyStamp } from "../../../../src/domain/reply-unread.ts";
import { itemsFrom } from "../../../../src/server/store/review-fold.ts";

const REVIEW = "r_unread";
const iso = (ms: number): string => new Date(ms).toISOString();

interface World {
  readonly dir: string;
  readonly now: { ms: number };
  readonly since: number;
  readonly unread: UnreadReplies;
  readonly file: string;
  ask(id: string, note?: string): Item;
  reply(item: Item, status?: string, at?: number | null): void;
  add(type: EventType, fields?: { item?: string; rev?: number; ts?: string; payload?: JsonObject }): void;
  item(id: string): Item;
}

function review(): Parameters<typeof newEvent>[0]["review"] {
  assert.ok(isSafeId(REVIEW));
  return REVIEW;
}

function world(t: TestContext): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-unread-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const log = createEventLog({ dir });
  const now = { ms: Date.now() };
  let count = 0;
  const add: World["add"] = (type, fields = {}) => {
    count += 1;
    log.append(REVIEW, [newEvent({ event: type, event_id: "evt_" + String(count), review: review(), ...fields })]);
  };
  const post = (item: Item): void => {
    add(EVENT.ITEM_READY, { item: item.id, rev: item.rev, payload: { draft: false, record: { ...item } } });
  };
  return {
    dir,
    now,
    since: now.ms - 60_000,
    unread: createUnreadReplies({ dir, now: () => now.ms }),
    file: eventsPath(dir, REVIEW),
    ask(id, note = "a comment") {
      const item = newItem({
        id,
        kind: KIND.COMMENT,
        state: STATE.READY,
        note,
        page_origin: "http://127.0.0.1:4321",
        page_path: "/a.html"
      });
      post(item);
      return item;
    },
    reply(item, status = "question", at = now.ms - 1000) {
      add(EVENT.REPLY_FOLDED, {
        item: item.id,
        rev: item.rev,
        ...(at === null ? {} : { ts: iso(at) }),
        payload: {
          accepted: true,
          state: status === "handled" ? STATE.HANDLED : STATE.READY,
          file: "replies-claude.jsonl",
          reply: { status, agent: "claude", text: status === "handled" ? null : "which?" }
        }
      });
    },
    add,
    item(id) {
      const found = itemsFrom(log.read(REVIEW)).find((one) => one.id === id);
      assert.ok(found);
      return found;
    }
  };
}

function run(steps: Generator<undefined, Unread>): { readonly unread: Unread; readonly pieces: number } {
  let pieces = 1;
  let step = steps.next();
  while (step.done !== true) {
    pieces += 1;
    step = steps.next();
  }
  return { unread: step.value, pieces };
}

const count = (w: World): Unread => run(w.unread.counting(REVIEW, w.since)).unread;

function stripLastTime(file: string): void {
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  const last = lines.pop() ?? "";
  fs.writeFileSync(file, [...lines, last.replace(/"ts":"[^"]*",?/, ""), ""].join("\n"));
}

function readSizes(t: TestContext): number[] {
  const sizes: number[] = [];
  const real = fs.readSync;
  t.mock.method(fs, "readSync", (fd: number, buffer: Buffer, offset: number, length: number, position: number) => {
    sizes.push(length);
    return real(fd, buffer, offset, length, position);
  });
  return sizes;
}

test("a question and a not handled reply count, a routine answer does not", (t) => {
  const w = world(t);
  w.reply(w.ask("a"), "question", w.now.ms - 3000);
  w.reply(w.ask("b"), "not_handled", w.now.ms - 2000);
  w.reply(w.ask("c"), "handled", w.now.ms - 1000);
  assert.deepEqual(count(w), { count: 2, questions: 1, newest_at: iso(w.now.ms - 2000) });
});

test("a reply before the cutoff never counts, at the cutoff it does, and one with no time never", (t) => {
  const w = world(t);
  w.reply(w.ask("old"), "question", w.since - 1);
  w.reply(w.ask("none"), "question", null);
  stripLastTime(w.file);
  assert.equal(count(w).count, 0);
  w.reply(w.ask("edge"), "question", w.since);
  assert.equal(count(w).count, 1);
});

test("opened, answered, replied to again, marked done or deleted: the reply stops counting", (t) => {
  const w = world(t);
  const [opened, answered, again, closed, deleted] = ["a", "b", "c", "d", "e"].map((id) => {
    const item = w.ask(id);
    w.reply(item);
    return item;
  });
  assert.ok(opened && answered && again && closed && deleted);
  assert.equal(count(w).count, 5);
  w.add(EVENT.REPLY_SEEN, { item: opened.id, payload: { stamp: replyStamp(w.item(opened.id)) ?? "" } });
  assert.equal(count(w).count, 4);
  w.add(EVENT.ITEM_READY, {
    item: answered.id,
    rev: 2,
    payload: { draft: false, record: { ...answered, rev: 2, note: "the April one" } }
  });
  assert.equal(count(w).count, 3);
  w.reply(again, "handled");
  assert.equal(count(w).count, 2);
  w.add(EVENT.ITEM_CLOSED, { item: closed.id, rev: closed.rev });
  assert.equal(count(w).count, 1);
  w.add(EVENT.ITEM_DELETED, { item: deleted.id, rev: deleted.rev });
  assert.deepEqual(count(w), { count: 0, questions: 0, newest_at: null });
});

test("a review with no log, and a log older than the cutoff, are not read", (t) => {
  const w = world(t);
  const sizes = readSizes(t);
  assert.equal(count(w).count, 0);
  w.reply(w.ask("a"));
  const old = new Date(w.since - 1000);
  fs.utimesSync(w.file, old, old);
  sizes.length = 0;
  assert.equal(count(w).count, 0);
  assert.deepEqual(sizes, []);
});

test("a log that did not move is not read again, and a grown one only its new lines", (t) => {
  const w = world(t);
  w.reply(w.ask("a", "x".repeat(20_000)));
  assert.equal(count(w).count, 1);
  const sizes = readSizes(t);
  assert.equal(count(w).count, 1);
  assert.deepEqual(sizes, []);
  const before = fs.statSync(w.file).size;
  w.reply(w.ask("b"));
  sizes.length = 0;
  assert.equal(count(w).count, 2);
  assert.deepEqual(sizes, [fs.statSync(w.file).size - before]);
});

test("a long log is folded in pieces, none larger than the limit, and reads as it would in one", (t) => {
  const w = world(t);
  for (let n = 0; n < 40; n += 1) w.reply(w.ask("i" + String(n), "y".repeat(20_000)));
  const size = fs.statSync(w.file).size;
  assert.ok(size > 3 * LOG_PIECE_BYTES);
  const sizes = readSizes(t);
  const done = run(w.unread.counting(REVIEW, w.since));
  assert.equal(done.unread.count, 40);
  assert.ok(done.pieces >= 4, String(done.pieces));
  assert.ok(Math.max(...sizes) <= LOG_PIECE_BYTES);
});

test("one line longer than a piece is still folded", (t) => {
  const w = world(t);
  w.reply(w.ask("a", "z".repeat(LOG_PIECE_BYTES + 100)));
  assert.equal(count(w).count, 1);
});

test("a log that grows while it is counted in pieces is right at the next count", (t) => {
  const w = world(t);
  for (let n = 0; n < 40; n += 1) w.reply(w.ask("i" + String(n), "y".repeat(20_000)));
  const steps = w.unread.counting(REVIEW, w.since);
  assert.equal(steps.next().done, false);
  w.reply(w.ask("late"));
  run(steps);
  assert.equal(count(w).count, 41);
});

test("a log rewritten while it is counted is counted from the new file", (t) => {
  const w = world(t);
  for (let n = 0; n < 40; n += 1) w.reply(w.ask("i" + String(n), "y".repeat(20_000)));
  const steps = w.unread.counting(REVIEW, w.since);
  assert.equal(steps.next().done, false);
  const lines = fs.readFileSync(w.file, "utf8").split("\n").filter(Boolean);
  fs.writeFileSync(w.file + ".new", lines.slice(0, 10).join("\n") + "\n");
  fs.renameSync(w.file + ".new", w.file);
  assert.equal(run(steps).unread.count, 5);
});

test("a rewritten log is folded from the top", (t) => {
  const w = world(t);
  w.reply(w.ask("a"));
  w.reply(w.ask("b"));
  assert.equal(count(w).count, 2);
  const lines = fs.readFileSync(w.file, "utf8").split("\n").filter(Boolean);
  fs.writeFileSync(w.file + ".new", lines.slice(0, 2).join("\n") + "\n");
  fs.renameSync(w.file + ".new", w.file);
  assert.equal(count(w).count, 1);
});

test("a new file in the log's place is never continued, however much longer it is", (t) => {
  const w = world(t);
  w.reply(w.ask("gone"));
  assert.equal(count(w).count, 1);
  const before = fs.statSync(w.file).size;
  w.ask("filler", "f".repeat(2000));
  w.reply(w.ask("kept"));
  const lines = fs.readFileSync(w.file, "utf8").split("\n").filter(Boolean);
  fs.writeFileSync(w.file + ".new", lines.slice(2).join("\n") + "\n");
  fs.renameSync(w.file + ".new", w.file);
  assert.ok(fs.statSync(w.file).size > before);
  assert.equal(count(w).count, 1);
});

test("a line still being written is read once it is whole", (t) => {
  const w = world(t);
  w.reply(w.ask("a"));
  const whole = fs.readFileSync(w.file, "utf8");
  fs.writeFileSync(w.file, whole.slice(0, -20));
  assert.equal(count(w).count, 0);
  fs.appendFileSync(w.file, whole.slice(-20));
  assert.equal(count(w).count, 1);
});

test("a log that cannot be read is an error, not a count of none, and the next count is right", (t) => {
  const w = world(t);
  w.reply(w.ask("a"));
  const real = fs.openSync;
  const refused = t.mock.method(fs, "openSync", () => {
    throw Object.assign(new Error("EMFILE: refused"), { code: "EMFILE" });
  });
  assert.throws(() => count(w), /EMFILE/);
  refused.mock.restore();
  assert.equal(fs.openSync, real);
  assert.equal(count(w).count, 1);
});

test("a fold leaves memory an hour after its log last grew; the count stays", (t) => {
  const w = world(t);
  w.reply(w.ask("a", "x".repeat(20_000)));
  assert.equal(count(w).count, 1);
  w.now.ms += FOLD_KEPT_MS + 60_000;
  const sizes = readSizes(t);
  assert.equal(count(w).count, 1);
  assert.deepEqual(sizes, []);
  w.reply(w.ask("b"), "question", w.now.ms);
  sizes.length = 0;
  assert.equal(count(w).count, 2);
  assert.deepEqual(sizes, [fs.statSync(w.file).size], "folded from the top again");
});

test("a fold inside the hour is continued", (t) => {
  const w = world(t);
  w.reply(w.ask("a", "x".repeat(20_000)));
  assert.equal(count(w).count, 1);
  w.now.ms += FOLD_KEPT_MS - 60_000;
  const before = fs.statSync(w.file).size;
  w.reply(w.ask("b"), "question", w.now.ms);
  const sizes = readSizes(t);
  assert.equal(count(w).count, 2);
  assert.deepEqual(sizes, [fs.statSync(w.file).size - before]);
});

test("forget drops everything held for a review", (t) => {
  const w = world(t);
  w.reply(w.ask("a"));
  assert.equal(count(w).count, 1);
  w.unread.forget(REVIEW);
  const sizes = readSizes(t);
  assert.equal(count(w).count, 1);
  assert.deepEqual(sizes, [fs.statSync(w.file).size]);
});
