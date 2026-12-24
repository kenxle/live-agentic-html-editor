/*
 * read-when: Changing src/server/store/review-shelf.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { createReadyFile } from "../../../../src/server/store/ready-file.ts";
import type { ReadyReview } from "../../../../src/server/store/ready-file.ts";
import { createReviewChanges } from "../../../../src/server/store/review-changes.ts";
import { createReviewShelf, otherName, RESCAN_INTERVAL_MS, RESCAN_TRACKED_MAX } from "../../../../src/server/store/review-shelf.ts";
import type { ReviewShelf } from "../../../../src/server/store/review-shelf.ts";

interface Process {
  readonly shelf: ReviewShelf;
  readonly changes: ReturnType<typeof createReviewChanges>;
  readonly ready: ReturnType<typeof createReadyFile>;
}

interface Rig {
  readonly dir: string;
  readonly clock: { at: number };
  readonly lines: string[];
  start(): Process;
  command(id: string): { token: string; meta: string; events: string };
}

function rig(t: TestContext): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-shelf-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines: string[] = [];
  const clock = { at: Date.now() };
  t.mock.method(console, "error", () => undefined);

  function start(): Process {
    const log = createEventLog({ dir, onServerLog: (line) => lines.push(line) });
    let shelf: ReviewShelf | null = null;
    const ready = createReadyFile({ dir, log, reviews: (): Iterable<ReadyReview> => shelf?.all() ?? [] });
    shelf = createReviewShelf({ dir, log, ready, now: () => clock.at });
    const changes = createReviewChanges({ dir, shelf, now: () => clock.at, ended: () => undefined });
    return { shelf, changes, ready };
  }

  function command(id: string): { token: string; meta: string; events: string } {
    const made = start().changes.create({ id, origins: ["null"], target_path: "/x/page.html", only_recorded_pages: true });
    const folder = path.join(dir, "reviews", id);
    return { token: made.token, meta: path.join(folder, "meta.json"), events: path.join(folder, "events.jsonl") };
  }

  return { dir, clock, lines, start, command };
}

function loadAll(shelf: ReviewShelf): void {
  const steps = shelf.loading(Infinity);
  while (steps.next().done !== true) continue;
}

function ready(dir: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(dir, "service.json"), "utf8"));
  assert.ok(typeof parsed === "object" && parsed !== null && "reviews" in parsed);
  const { reviews } = parsed;
  assert.ok(typeof reviews === "object" && reviews !== null);
  return { ...reviews };
}

function failingRead(t: TestContext, file: string): () => void {
  const real = fs.readFileSync;
  const mock = t.mock.method(fs, "readFileSync", (...args: unknown[]) => {
    if (args[0] === file) throw Object.assign(new Error("EMFILE: not now"), { code: "EMFILE" });
    const read: unknown = Reflect.apply(real, fs, args);
    return read;
  });
  return () => {
    mock.mock.restore();
  };
}

function reads(t: TestContext): () => number {
  const spy = t.mock.method(fs, "readFileSync");
  return () => spy.mock.calls.filter((call) => String(call.arguments[0]).endsWith("meta.json")).length;
}

test("a review made since the start is learned from disk, and is in service.json before the answer", (t) => {
  const r = rig(t);
  const server = r.start();
  server.ready.write({ port: 1 });
  const made = r.command("late");
  assert.equal(server.shelf.get("late"), null, "the server does not hold it: it started first");
  assert.equal(server.shelf.ensureKnown("late")?.token, made.token);
  assert.ok("late" in ready(r.dir));
  assert.ok(r.lines.some((line) => line.includes("review late learned from disk")));
  assert.equal(server.shelf.ensureKnown("r-not-real"), null);
  assert.equal(server.shelf.ensureKnown(null), null);
  assert.equal(server.shelf.ensureKnown(7), null);
  assert.equal(server.shelf.get(7), null);
  assert.equal(server.shelf.get("toString"), null);
});

test("an unsafe id makes no look at the disk", (t) => {
  const r = rig(t);
  const { shelf } = r.start();
  const exists = t.mock.method(fs, "existsSync");
  const lstat = t.mock.method(fs, "lstatSync");
  assert.equal(shelf.ensureKnown("../x"), null);
  assert.equal(shelf.load("../x"), null);
  assert.equal(exists.mock.callCount() + lstat.mock.callCount(), 0);
  assert.equal(r.lines.length, 0);
});

test("a folder that is not owner-only is not learned", (t) => {
  const r = rig(t);
  const { shelf } = r.start();
  r.command("open");
  fs.chmodSync(path.join(r.dir, "reviews", "open"), 0o755);
  assert.equal(shelf.ensureKnown("open"), null);
  assert.ok(r.lines.some((line) => line.includes("not owner-only")));
});

test("one look in 3 s for an id, however hard it is asked", (t) => {
  const r = rig(t);
  const { shelf } = r.start();
  assert.equal(shelf.ensureKnown("hammered"), null);
  r.command("hammered");
  for (let i = 0; i < 50; i += 1) assert.equal(shelf.ensureKnown("hammered"), null);
  r.clock.at += RESCAN_INTERVAL_MS;
  assert.notEqual(shelf.ensureKnown("hammered"), null);
});

test("64 ids are remembered: the 65th leaves the first out, which may look again", (t) => {
  const r = rig(t);
  const { shelf } = r.start();
  assert.equal(shelf.ensureKnown("first"), null);
  assert.equal(shelf.ensureKnown("second"), null);
  for (let i = 0; i < RESCAN_TRACKED_MAX - 1; i += 1) shelf.ensureKnown("other" + String(i));
  r.command("first");
  r.command("second");
  assert.equal(shelf.ensureKnown("second"), null, "still remembered");
  assert.notEqual(shelf.ensureKnown("first"), null, "forgotten");
});

test("a start holds every review, reading each meta.json once, and stops after each count", (t) => {
  const r = rig(t);
  const made = r.start().changes;
  for (let i = 0; i < 300; i += 1) made.create({ id: "r" + String(i) });
  const { shelf } = r.start();
  const read = reads(t);
  const steps = shelf.loading(50);
  let stops = 0;
  while (steps.next().done !== true) stops += 1;
  assert.equal(shelf.list().length, 300);
  assert.equal(read(), 300);
  assert.equal(stops, 12, "six while the files are read, six while they are held");
});

test("load reads one review's meta.json and no other", (t) => {
  const r = rig(t);
  r.command("one");
  r.command("two");
  const { shelf } = r.start();
  const read = reads(t);
  assert.equal(shelf.load("one")?.id, "one");
  assert.equal(read(), 1);
  assert.deepEqual(shelf.list(), ["one"]);
  assert.equal(shelf.load("absent"), null);
  assert.equal(fs.existsSync(path.join(r.dir, "reviews", "absent")), false);
});

test("unreadable at the start and readable later: the next request finds it, and the bytes never moved", (t) => {
  const r = rig(t);
  const made = r.command("r1");
  const bytes = fs.readFileSync(made.meta, "utf8");
  const restore = failingRead(t, made.meta);
  const { shelf } = r.start();
  loadAll(shelf);
  assert.equal(shelf.get("r1"), null);
  assert.equal(r.lines.filter((line) => line.includes("STARTUP ERROR: review r1: its meta.json could not be read just now")).length, 1);
  assert.equal(shelf.ensureKnown("r1"), null);
  restore();
  assert.equal(fs.readFileSync(made.meta, "utf8"), bytes);
  r.clock.at += RESCAN_INTERVAL_MS;
  assert.equal(shelf.ensureKnown("r1")?.only_recorded_pages, true);
});

test("a request never repairs: a damaged or missing meta.json stays as it is", (t) => {
  const r = rig(t);
  const made = r.command("r1");
  const { shelf } = r.start();
  fs.writeFileSync(made.meta, "{ half");
  assert.equal(shelf.ensureKnown("r1"), null);
  assert.equal(fs.readFileSync(made.meta, "utf8"), "{ half");
  assert.ok(r.lines.some((line) => line.includes("not learning review \"r1\"")));
  fs.unlinkSync(made.meta);
  r.clock.at += 10 * 60 * 1000;
  assert.equal(shelf.ensureKnown("r1"), null);
  assert.equal(fs.existsSync(made.meta), false);
});

test("a start says nothing of a review that is being made, and makes an older one again", (t) => {
  const r = rig(t);
  const made = r.command("r1");
  fs.mkdirSync(path.join(r.dir, "reviews", "empty"), { mode: 0o700 });
  fs.unlinkSync(made.meta);
  const before = r.lines.length;
  const young = r.start().shelf;
  loadAll(young);
  assert.equal(young.get("r1"), null);
  assert.equal(r.lines.length, before, "nothing is said");
  assert.equal(fs.existsSync(made.meta), false);

  r.clock.at += 61 * 1000;
  const later = r.start().shelf;
  loadAll(later);
  assert.equal(later.get("r1")?.token, made.token);
  assert.equal(later.get("empty"), null);
  assert.ok(r.lines.some((line) => line.includes("review r1 recovered from its log after its meta.json is missing. Its pages, its source, --only and any retirement are not in the log.")));
});

test("made again from its log, a meta.json holds what the log knows, and the damaged bytes are kept", (t) => {
  const r = rig(t);
  const made = r.command("r1");
  fs.writeFileSync(made.meta, "{ half");
  loadAll(r.start().shelf);
  assert.equal(fs.readFileSync(made.meta + ".damaged", "utf8"), "{ half");
  const meta: unknown = JSON.parse(fs.readFileSync(made.meta, "utf8"));
  assert.ok(typeof meta === "object" && meta !== null);
  assert.deepEqual(Object.keys(meta), ["id", "token", "origins", "agent_session_id", "created_at"]);
});

test("a folder whose name is no safe id is passed over with a log line", (t) => {
  const r = rig(t);
  r.command("r1");
  fs.mkdirSync(path.join(r.dir, "reviews", ".hidden"));
  const { shelf } = r.start();
  loadAll(shelf);
  assert.deepEqual(shelf.list(), ["r1"]);
  assert.ok(r.lines.some((line) => line.includes("ignoring a review directory whose name is not a safe id: \".hidden\"")));
});

function ignoringCase(t: TestContext, dir: string): void {
  const real = fs.realpathSync.native;
  if (fs.existsSync(path.join(dir, "reviews", "RABC123"))) return;
  fs.cpSync(path.join(dir, "reviews", "rabc123"), path.join(dir, "reviews", "RABC123"), { recursive: true });
  fs.chmodSync(path.join(dir, "reviews", "RABC123"), 0o700);
  t.mock.method(fs.realpathSync, "native", (file: string) => {
    const found = real(file);
    return path.basename(found) === "RABC123" ? path.join(path.dirname(found), "rabc123") : found;
  });
}

test("a folder's name on the disk is the id only when the letters are the same case", () => {
  assert.equal(otherName("rabc123", "/s/reviews/rabc123"), null);
  assert.equal(otherName("RABC123", "/s/reviews/rabc123"), "rabc123");
});

test("another letter case of a review's id is not that review, asked about or loaded", (t) => {
  const r = rig(t);
  r.command("rabc123");
  ignoringCase(t, r.dir);
  const server = r.start();
  assert.equal(server.shelf.ensureKnown("RABC123"), null);
  assert.equal(server.shelf.load("RABC123"), null);
  assert.deepEqual(server.shelf.list(), []);
  assert.ok(r.lines.some((line) => line.includes("RABC123") && line.includes("rabc123")));
  assert.notEqual(server.shelf.ensureKnown("rabc123"), null);
});

test("no review is made beside one whose id differs only by case", (t) => {
  const r = rig(t);
  const made = r.command("rabc123");
  const before = fs.readFileSync(made.meta, "utf8");
  ignoringCase(t, r.dir);
  const server = r.start();
  assert.throws(() => server.changes.create({ id: "RABC123" }), /RABC123.*named "rabc123"/);
  assert.equal(fs.readFileSync(made.meta, "utf8"), before);
  assert.equal(server.changes.create({ id: "r-new" }).id, "r-new");
});
