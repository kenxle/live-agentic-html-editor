/*
 * read-when: Changing src/server/menu-bar/kept-parts.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createKeptParts, FULL_PASS_BEATS } from "../../../../src/server/menu-bar/kept-parts.ts";
import type { KeptParts, ReadPart } from "../../../../src/server/menu-bar/kept-parts.ts";
import { createUnreadReplies, LOG_PIECE_BYTES } from "../../../../src/server/menu-bar/unread.ts";
import { partOf } from "./menu-rows.ts";
import type { PartSpec } from "./menu-rows.ts";

interface World {
  readonly kept: KeptParts;
  readonly read: string[];
  readonly lines: string[];
  readonly forgotten: string[];
  readonly specs: Map<string, PartSpec & { readonly notRead?: boolean; readonly partial?: boolean }>;
  listing: "ok" | "fails";
  add(id: string, mtimeMs?: number, spec?: Partial<PartSpec>): void;
  write(id: string, bytes?: number): void;
  remove(id: string): void;
}

function world(t: TestContext): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-kept-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const read: string[] = [];
  const lines: string[] = [];
  const forgotten: string[] = [];
  const specs: World["specs"] = new Map();
  const log = (id: string): string => path.join(dir, "reviews", id, "events.jsonl");
  const made: World = {
    read,
    lines,
    forgotten,
    specs,
    listing: "ok",
    kept: createKeptParts({
      dir,
      reader: {
        reviewIds: () => {
          if (made.listing === "fails") throw new Error("EMFILE: no listing");
          return [...specs.keys()].sort();
        },
        reviewPart: (id): ReadPart => {
          read.push(id);
          const spec = specs.get(id);
          assert.ok(spec);
          return { ...partOf(spec), notRead: spec.notRead, partial: spec.partial };
        }
      },
      unread: createUnreadReplies({ dir, now: () => Date.now() }),
      forgotten: (id) => forgotten.push(id),
      log: (line) => lines.push(line)
    }),
    add(id, mtimeMs, spec = {}) {
      fs.mkdirSync(path.dirname(log(id)), { recursive: true });
      fs.writeFileSync(log(id), "");
      if (mtimeMs !== undefined) fs.utimesSync(log(id), new Date(mtimeMs), new Date(mtimeMs));
      specs.set(id, { id, ...spec });
    },
    write(id, bytes = 1) {
      fs.appendFileSync(log(id), "\n".repeat(bytes));
    },
    remove(id) {
      specs.delete(id);
      fs.rmSync(path.join(dir, "reviews", id), { recursive: true, force: true });
    }
  };
  return made;
}

const all = (): boolean => false;
const onePiece = (): boolean => true;
const held = (w: World): string[] => [...w.kept.all()].map((part) => part.info.id);

function drain(w: World): void {
  while (w.kept.work(all)) continue;
}

test("the first look goes newest log first", (t) => {
  const w = world(t);
  w.add("r_old", 1_000_000);
  w.add("r_new", 3_000_000);
  w.add("r_mid", 2_000_000);
  w.kept.beat(0);
  assert.equal(w.kept.left(), 3);
  drain(w);
  assert.deepEqual(w.read, ["r_new", "r_mid", "r_old"]);
  assert.equal(w.kept.left(), 0);
  assert.deepEqual(held(w), ["r_mid", "r_new", "r_old"]);
});

test("work does at least one piece, and says whether more is queued", (t) => {
  const w = world(t);
  ["r_a", "r_b", "r_c"].forEach((id) => {
    w.add(id);
  });
  w.kept.beat(0);
  assert.equal(w.kept.work(onePiece), true);
  assert.equal(w.read.length, 0, "ordering them is a piece");
  assert.equal(w.kept.work(onePiece), true);
  assert.equal(w.read.length, 1);
  assert.equal(w.kept.left(), 2);
});

test("a touched review is read before the ones still waiting for their first look, and only once", (t) => {
  const w = world(t);
  w.add("r_a", 1_000_000);
  w.add("r_b", 2_000_000);
  w.kept.beat(0);
  w.kept.work(onePiece);
  w.kept.touched("r_a");
  drain(w);
  assert.deepEqual(w.read, ["r_a", "r_b"]);
});

test("one touched before the first beat or while waiting for its first look is counted once", (t) => {
  const w = world(t);
  w.add("r_a");
  w.add("r_b");
  w.kept.touched("r_a");
  w.kept.beat(0);
  assert.equal(w.kept.left(), 2);
  w.kept.work(onePiece);
  w.kept.touched("r_b");
  assert.equal(w.kept.left(), 2);
});

test("a touched review is rebuilt and its session counted as changed; an idle beat rebuilds nothing", (t) => {
  const w = world(t);
  w.add("r_a", undefined, { sessionId: "s_a" });
  w.add("r_b", undefined, { sessionId: "s_b" });
  w.kept.beat(0);
  drain(w);
  assert.deepEqual([...w.kept.changedSessions()].sort(), ["s_a", "s_b"]);
  assert.deepEqual([...w.kept.rebuilt()].sort(), ["r_a", "r_b"]);
  w.kept.beat(0);
  drain(w);
  assert.deepEqual([[...w.kept.changedSessions()], w.kept.rebuilt()], [[], []]);
  w.write("r_b");
  w.kept.touched("r_b");
  assert.equal(w.kept.left(), 1);
  drain(w);
  assert.deepEqual([[...w.kept.changedSessions()], w.kept.rebuilt()], [["s_b"], ["r_b"]]);
});

test("a write nobody said shows within a full pass of beats", (t) => {
  const w = world(t);
  for (let n = 0; n < 2 * FULL_PASS_BEATS; n += 1) w.add("r_" + String(n).padStart(3, "0"));
  w.kept.beat(0);
  drain(w);
  w.kept.rebuilt();
  w.write("r_005");
  const rebuilt: string[] = [];
  for (let n = 0; n < FULL_PASS_BEATS; n += 1) {
    w.kept.beat(0);
    drain(w);
    rebuilt.push(...w.kept.rebuilt());
  }
  assert.deepEqual(rebuilt, ["r_005"]);
});

test("ready holds the reviews an agent can still answer", (t) => {
  const w = world(t);
  w.add("r_ready", undefined, { ready: 1 });
  w.add("r_ended", undefined, { ready: 1, ended: true });
  w.add("r_none");
  w.kept.beat(0);
  drain(w);
  assert.deepEqual([...w.kept.ready()], ["r_ready"]);
});

test("a new review is read at the next beat, and a removed one is forgotten", (t) => {
  const w = world(t);
  w.add("r_a", undefined, { sessionId: "s_a" });
  w.kept.beat(0);
  drain(w);
  w.add("r_b");
  w.remove("r_a");
  w.kept.changedSessions();
  w.kept.beat(0);
  drain(w);
  assert.deepEqual(held(w), ["r_b"]);
  assert.deepEqual(w.forgotten, ["r_a"]);
  assert.deepEqual([...w.kept.changedSessions()].sort(), ["s_a", "s_one"]);
});

test("a review that cannot be read is left out, said once, tried at each beat, and counted as not yet read", (t) => {
  const w = world(t);
  w.add("r_a", undefined, {});
  w.specs.set("r_a", { id: "r_a", notRead: true });
  w.kept.beat(0);
  drain(w);
  w.kept.beat(0);
  drain(w);
  assert.deepEqual(held(w), []);
  assert.equal(w.read.length, 2);
  assert.deepEqual(w.lines, ["summary: left out review r_a, which could not be read: one of its files could not be read just now"]);
  assert.equal(w.kept.behind(), true);
  w.specs.set("r_a", { id: "r_a" });
  w.kept.beat(0);
  drain(w);
  assert.deepEqual([held(w), w.kept.behind()], [["r_a"], false]);
});

test("one that was in the answer stays as it was", (t) => {
  const w = world(t);
  w.add("r_a", undefined, { waiting: 1 });
  w.kept.beat(0);
  drain(w);
  w.specs.set("r_a", { id: "r_a", notRead: true });
  w.write("r_a");
  w.kept.touched("r_a");
  drain(w);
  assert.equal([...w.kept.all()][0]?.info.summary.waiting, 1);
  assert.match(w.lines[0] ?? "", /^summary: kept review r_a/);
});

test("one placed without something that is not its own is counted, and read again each beat", (t) => {
  const w = world(t);
  w.add("r_a", undefined, {});
  w.specs.set("r_a", { id: "r_a", partial: true });
  w.kept.beat(0);
  drain(w);
  assert.deepEqual([held(w), w.kept.behind(), w.kept.left()], [["r_a"], false, 0]);
  w.kept.beat(0);
  drain(w);
  assert.equal(w.read.length, 2);
});

test("a listing that fails keeps what was listed and says so; with nothing listed it is an error", (t) => {
  const cold = world(t);
  cold.listing = "fails";
  assert.throws(() => {
    cold.kept.beat(0);
  }, /no listing/);
  const w = world(t);
  w.add("r_a");
  w.kept.beat(0);
  drain(w);
  w.listing = "fails";
  w.kept.beat(0);
  assert.deepEqual([held(w), w.kept.behind()], [["r_a"], true]);
  w.listing = "ok";
  w.kept.beat(0);
  assert.equal(w.kept.behind(), false);
});

test("a review that goes away while its log is being read does not come back", (t) => {
  const w = world(t);
  w.add("r_long");
  w.add("r_short");
  w.write("r_long", 3 * LOG_PIECE_BYTES);
  w.kept.beat(0);
  while (!w.read.includes("r_long")) w.kept.work(onePiece);
  w.remove("r_long");
  w.kept.beat(0);
  drain(w);
  w.kept.beat(0);
  drain(w);
  assert.deepEqual(held(w), ["r_short"]);
  assert.equal(w.kept.behind(), false);
});
