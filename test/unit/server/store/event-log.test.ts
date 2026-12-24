/*
 * read-when: Changing src/server/store/event-log.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import type { EventLog, EventLogOptions } from "../../../../src/server/store/event-log.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";

const REVIEW = "review-1";
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

interface Fixture {
  readonly dir: string;
  readonly file: string;
  readonly log: EventLog;
  readonly open: (options?: Omit<EventLogOptions, "dir">) => EventLog;
}

function setup(t: TestContext, options: Omit<EventLogOptions, "dir"> = {}): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-event-log-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const open = (more: Omit<EventLogOptions, "dir"> = {}): EventLog => createEventLog({ dir, now: () => NOW, ...more });
  return { dir, file: path.join(dir, "reviews", REVIEW, "events.jsonl"), log: open(options), open };
}

function event(id: string, extra: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return { event: "item.created", event_id: id, ...extra };
}

function numbered(count: number): Record<string, unknown>[] {
  return [...Array(count).keys()].map((i) => event("ev_" + String(i)));
}

function ids(events: readonly { readonly event_id: string }[]): string[] {
  return events.map((each) => each.event_id);
}

function seqs(events: readonly Readonly<Record<string, unknown>>[]): unknown[] {
  return events.map((each) => each["seq"]);
}

function onDisk(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function serverLog(dir: string): string[] {
  const file = path.join(dir, "helper.log");
  if (!fs.existsSync(file)) return [];
  return onDisk(file)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(line.indexOf(" ") + 1));
}

function forbidWholeReads(t: TestContext, file: string): () => number {
  const real = fs.readFileSync;
  let knocks = 0;
  const mock = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof fs.readFileSync>) => {
    if (args[0] === file) knocks += 1;
    return real(...args);
  });
  return () => {
    mock.mock.restore();
    return knocks;
  };
}

test("a stored event is one line: the event as given, with the log's review, seq and time", (t) => {
  const { log, file } = setup(t);
  const result = log.append(REVIEW, event("ev_1", { seq: 99, note: "mine", received_at: "then", review: "other" }));
  assert.deepEqual(result, { accepted: ["ev_1"], duplicates: [], rejected: [], seq: 1 });
  assert.equal(
    onDisk(file),
    '{"event":"item.created","event_id":"ev_1","seq":1,"note":"mine","received_at":"2026-01-02T03:04:05.000Z","review":"review-1"}\n'
  );
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
});

test("events are idempotent by event_id, never by item and revision", (t) => {
  const { log } = setup(t);
  log.append(REVIEW, [event("ev_1", { item: "c_1", rev: 1 }), event("ev_2", { item: "c_1", rev: 1 })]);
  const again = log.append(REVIEW, [event("ev_2", { item: "c_1", rev: 1 }), event("ev_3"), event("ev_3")]);
  assert.deepEqual(again.accepted, ["ev_3"]);
  assert.deepEqual(again.duplicates, ["ev_2", "ev_3"]);
  assert.deepEqual(ids(log.read(REVIEW)), ["ev_1", "ev_2", "ev_3"]);
  assert.deepEqual(seqs(log.read(REVIEW)), [1, 2, 3]);
});

test("each refusal has its own reason, the first that holds, and the rest of the post is stored", (t) => {
  const { log } = setup(t);
  const seen = (extra: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
    event: "reply.seen",
    event_id: "ev_seen",
    item: "c_1",
    stamp: "s",
    ...extra
  });
  const forged = createFixtures({ seed: "log" }).forgedRuns()[0];
  assert.ok(forged);
  const result = log.append(REVIEW, [
    null,
    "text",
    [event("ev_in_a_list")],
    { event: "nonsense" },
    event(""),
    { event: "nonsense", event_id: "ev_type" },
    { event_id: "ev_untyped" },
    seen({ item: "", stamp: "" }),
    seen({ stamp: "x".repeat(65) }),
    seen({ a: 1, b: 2, c: 3, d: 4, rev: null }),
    event("ev_choice", { record: { kind: "comment", choice: { group: "g", answer: "a" } } }),
    event("ev_run", { record: forged.item }),
    seen({ event_id: "ev_ok", rev: null, ts: "t", seq: 3, review: "r" }),
    event("ev_fine", { record: "not an object" })
  ]);
  assert.deepEqual(result.accepted, ["ev_ok", "ev_fine"]);
  assert.deepEqual(result.rejected.slice(0, 10), [
    { code: "EVENT_NOT_AN_OBJECT", reason: "an event must be a JSON object" },
    { code: "EVENT_NOT_AN_OBJECT", reason: "an event must be a JSON object" },
    { code: "EVENT_NOT_AN_OBJECT", reason: "an event must be a JSON object" },
    { code: "EVENT_ID_MISSING", reason: "missing event_id, which is the idempotence key" },
    { code: "EVENT_ID_MISSING", reason: "missing event_id, which is the idempotence key" },
    { event_id: "ev_type", code: "EVENT_TYPE_UNKNOWN", reason: 'unknown event type "nonsense"' },
    { event_id: "ev_untyped", code: "EVENT_TYPE_UNKNOWN", reason: "unknown event type undefined" },
    { event_id: "ev_seen", code: "READ_MARK_REFUSED", reason: "reply.seen needs an item id" },
    { event_id: "ev_seen", code: "READ_MARK_REFUSED", reason: "reply.seen needs a stamp of 1 to 64 characters" },
    { event_id: "ev_seen", code: "READ_MARK_REFUSED", reason: "reply.seen carries only item and stamp, not a, b, c" }
  ]);
  const [choice, run] = result.rejected.slice(10);
  assert.equal(choice?.code, "CHOICE_REFUSED");
  assert.equal(choice.reason, "CHOICE_REFUSED: choice is set only on a choice record, and this is a comment");
  assert.equal(run?.code, forged.code);
  assert.ok(run.reason.startsWith(forged.code + ": "));
  assert.equal(result.seq, 2);
});

test("a refused event does not use up its id: the same id, fixed, is stored", (t) => {
  const { log } = setup(t);
  const bad = createFixtures({ seed: "log" }).forgedRuns()[0];
  const good = createFixtures({ seed: "log" }).runFixtures()[0];
  assert.ok(bad && good);
  assert.equal(log.append(REVIEW, event("ev_1", { record: bad.item })).rejected.length, 1);
  assert.deepEqual(log.append(REVIEW, event("ev_1", { record: good.item })).accepted, ["ev_1"]);
});

test("one post is one write, and it is heard once", (t) => {
  const heard: string[] = [];
  const { log, file } = setup(t, { onAppend: (review) => heard.push(review) });
  log.currentSeq(REVIEW);
  const writes = t.mock.method(fs, "appendFileSync");
  log.append(
    REVIEW,
    numbered(40)
  );
  assert.equal(writes.mock.callCount(), 1);
  writes.mock.restore();
  log.append(REVIEW, event("ev_0"));
  log.append(REVIEW, []);
  assert.deepEqual(heard, [REVIEW]);
  assert.equal(onDisk(file).split("\n").length, 41);
});

test("two writers over one folder give out each number once and know each other's ids", (t) => {
  const { log, open } = setup(t);
  const other = open();
  log.currentSeq(REVIEW);
  other.currentSeq(REVIEW);
  log.append(REVIEW, event("ev_a"));
  other.append(REVIEW, event("ev_b"));
  log.append(REVIEW, event("ev_c"));
  assert.deepEqual(other.append(REVIEW, event("ev_c")).duplicates, ["ev_c"]);
  assert.deepEqual(seqs(log.read(REVIEW)), [1, 2, 3]);
});

test("a half line stays in the file, is passed over, and the next line starts on its own", (t) => {
  const { dir, file, log, open } = setup(t);
  log.append(REVIEW, [event("ev_1"), event("ev_2")]);
  fs.appendFileSync(file, '{"event":"item.created","event_id":"ev_3","re');
  const torn = onDisk(file);

  const reopened = open();
  assert.deepEqual(ids(reopened.read(REVIEW)), ["ev_1", "ev_2"]);
  assert.equal(onDisk(file), torn);
  assert.deepEqual(serverLog(dir), []);

  reopened.append(REVIEW, event("ev_4"));
  assert.ok(onDisk(file).startsWith(torn + "\n"));
  assert.deepEqual(ids(reopened.read(REVIEW)), ["ev_1", "ev_2", "ev_4"]);
  assert.deepEqual(seqs(reopened.read(REVIEW)), [1, 2, 3]);
  assert.deepEqual(serverLog(dir), ["review review-1: the last line of its log had no newline; ended it there and kept its bytes"]);
});

test("a whole event that lost only its newline counts again", (t) => {
  const { file, log } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.appendFileSync(file, JSON.stringify(event("ev_2", { seq: 2 })));
  const result = log.append(REVIEW, [event("ev_2"), event("ev_3")]);
  assert.deepEqual(result.duplicates, ["ev_2"]);
  assert.deepEqual(result.accepted, ["ev_3"]);
  assert.deepEqual(seqs(log.read(REVIEW)), [1, 2, 3]);
});

test("a reader never changes the file", (t) => {
  const { file, log, open } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.appendFileSync(file, '{"half');
  const long = new Date(NOW);
  fs.utimesSync(file, long, long);
  const before = fs.statSync(file);
  const reader = open();
  reader.read(REVIEW);
  reader.since(REVIEW, 0);
  reader.epoch(REVIEW);
  reader.currentSeq(REVIEW);
  const after = fs.statSync(file);
  assert.deepEqual([after.size, after.mtimeMs, after.ino], [before.size, before.mtimeMs, before.ino]);
});

test("a disk that fills part way: nothing is reported stored, and the retry stores each event once", (t) => {
  const heard: string[] = [];
  const { file, log } = setup(t, { onAppend: (review) => heard.push(review) });
  log.append(REVIEW, event("ev_0"));
  const before = onDisk(file);
  const post = [event("ev_1"), event("ev_2"), event("ev_3")];

  const realAppend = fs.appendFileSync;
  const full = t.mock.method(fs, "appendFileSync", (target: string, data: string) => {
    realAppend(target, data.slice(0, data.indexOf("\n") + 20));
    throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
  });
  assert.throws(() => log.append(REVIEW, post), /no space left/);
  full.mock.restore();
  assert.equal(heard.length, 2);
  assert.equal(log.currentSeq(REVIEW), 1);

  const retry = log.append(REVIEW, post);
  assert.deepEqual(retry.duplicates, ["ev_1"]);
  assert.deepEqual(retry.accepted, ["ev_2", "ev_3"]);
  assert.deepEqual(ids(log.read(REVIEW)), ["ev_0", "ev_1", "ev_2", "ev_3"]);
  assert.deepEqual(seqs(log.read(REVIEW)), [1, 2, 3, 4]);
  assert.ok(onDisk(file).startsWith(before));
});

test("a helper log that cannot be written never fails an append", (t) => {
  const { dir, file, log } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.appendFileSync(file, "half");
  fs.mkdirSync(path.join(dir, "helper.log"));
  assert.deepEqual(log.append(REVIEW, event("ev_2")).accepted, ["ev_2"]);
});

test("a line the helper log could not take is dropped, and its writer goes on", (t) => {
  const { dir, log } = setup(t);
  fs.mkdirSync(path.join(dir, "helper.log"));
  assert.equal(log.serverLog("a window was refused"), "");
});

test("unreadable lines are reported once, by the first append, and never by a reader", (t) => {
  const { dir, file, log, open } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.appendFileSync(file, 'not json\n\n[1]\n{"event":"nonsense"}\n');

  const reader = open();
  assert.deepEqual(ids(reader.read(REVIEW)), ["ev_1"]);
  reader.since(REVIEW, 0);
  assert.deepEqual(serverLog(dir), []);

  reader.append(REVIEW, event("ev_2"));
  reader.append(REVIEW, event("ev_3"));
  assert.equal(serverLog(dir).length, 1);
  assert.match(String(serverLog(dir)[0]), /^review review-1 has an unreadable log line: not JSON: .*\(and 2 more\)$/);
});

test("ids a compaction took out count as stored, when the log is opened and after a rewrite", (t) => {
  const { file, log, open } = setup(t);
  log.append(REVIEW, event("ev_keep"));
  fs.writeFileSync(file + ".compacted-ids", '"ev_gone"\nnot json\n7\n\n');
  assert.deepEqual(open().append(REVIEW, event("ev_gone")).duplicates, ["ev_gone"]);

  const running = open();
  running.currentSeq(REVIEW);
  fs.writeFileSync(file + ".compacted-ids", '"ev_gone"\n"ev_later"\n');
  fs.writeFileSync(file + ".new", onDisk(file));
  fs.renameSync(file + ".new", file);
  assert.deepEqual(running.append(REVIEW, event("ev_later")).duplicates, ["ev_later"]);
});

test("a compacted-ids file that cannot be read is said, and the log still opens", (t) => {
  const { dir, file, log, open } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.mkdirSync(file + ".compacted-ids");
  assert.deepEqual(open().append(REVIEW, event("ev_2")).accepted, ["ev_2"]);
  assert.match(String(serverLog(dir)[0]), /^review review-1: could not read its compacted-ids file: /);
});

test("a symlinked events.jsonl is refused on first use", (t) => {
  const { dir, file, log, open } = setup(t);
  log.append(REVIEW, event("ev_1"));
  fs.renameSync(file, path.join(dir, "elsewhere"));
  fs.symlinkSync(path.join(dir, "elsewhere"), file);
  assert.throws(() => open().read(REVIEW), /refusing to follow a symlink/);
});

test("since answers from the newest 256 events, and reads the file only for older ones", (t) => {
  const { file, log } = setup(t);
  log.append(
    REVIEW,
    numbered(257)
  );
  log.since(REVIEW, 0);
  const wholeReads = forbidWholeReads(t, file);
  assert.equal(log.since(REVIEW, 1).length, 256);
  assert.deepEqual(seqs(log.since(REVIEW, 255)), [256, 257]);
  assert.deepEqual(log.since(REVIEW, 257), []);
  assert.equal(wholeReads(), 0);
  const older = forbidWholeReads(t, file);
  assert.equal(log.since(REVIEW).length, 257);
  assert.equal(log.since(REVIEW, null).length, 257);
  assert.equal(older(), 2);
});

test("what is kept is at most 1 MiB, and always the newest event", (t) => {
  const { file, log } = setup(t);
  for (const id of ["a", "b", "c"]) log.append(REVIEW, event(id, { big: "x".repeat(600 * 1024) }));
  log.since(REVIEW, 0);
  const wholeReads = forbidWholeReads(t, file);
  assert.deepEqual(ids(log.since(REVIEW, 2)), ["c"]);
  assert.equal(wholeReads(), 0);
  const older = forbidWholeReads(t, file);
  assert.deepEqual(ids(log.since(REVIEW, 1)), ["b", "c"]);
  assert.equal(older(), 1);

  log.append(REVIEW, event("huge", { big: "x".repeat(2 * 1024 * 1024) }));
  log.since(REVIEW, 3);
  const huge = forbidWholeReads(t, file);
  assert.deepEqual(ids(log.since(REVIEW, 3)), ["huge"]);
  assert.equal(huge(), 0);
});

test("looking at an unchanged file reads two short windows and none of its events", (t) => {
  const { log } = setup(t);
  log.append(
    REVIEW,
    numbered(50)
  );
  log.since(REVIEW, 0);
  const stats = t.mock.method(fs, "statSync");
  const reads = t.mock.method(fs, "readSync");
  log.since(REVIEW, 50);
  assert.equal(stats.mock.callCount(), 1);
  assert.deepEqual(
    reads.mock.calls.map((call) => call.result),
    [256, 256]
  );
});

test("long lines of four byte characters survive the 64 KiB reads and a write that splits one", (t) => {
  const { file, log, open } = setup(t);
  const words = "\u{1F600}".repeat(50 * 1024);
  log.append(REVIEW, [event("ev_1", { words }), event("ev_2", { words: "a" + words })]);
  const bytes = fs.readFileSync(file);
  fs.writeFileSync(file, "");
  const reader = open();
  const cut = bytes.indexOf(0x0a) + 1 + 100_003;
  fs.appendFileSync(file, bytes.subarray(0, cut));
  assert.deepEqual(ids(reader.since(REVIEW, 0)), ["ev_1"]);
  fs.appendFileSync(file, bytes.subarray(cut));
  const got = reader.since(REVIEW, 1);
  assert.deepEqual(ids(got), ["ev_2"]);
  assert.equal(got[0]?.["words"], "a" + words);
  assert.equal(reader.epoch(REVIEW), 0);
  assert.equal(reader.read(REVIEW)[0]?.["words"], words);
});

function lines(file: string): string[] {
  return onDisk(file).split("\n").filter(Boolean);
}

test("a file that is not what was read plus new lines is read again, and the epoch moves", (t) => {
  const higher = JSON.stringify(event("ev_more", { seq: 9 })) + "\n";
  const changes: readonly (readonly [string, (file: string) => void])[] = [
    [
      "shorter",
      (file) => {
        fs.writeFileSync(file, lines(file).slice(1).join("\n") + "\n");
      }
    ],
    [
      "replaced",
      (file) => {
        fs.writeFileSync(file + ".new", onDisk(file));
        fs.renameSync(file + ".new", file);
      }
    ],
    [
      "same length",
      (file) => {
        fs.writeFileSync(file, onDisk(file).replace("zzzz", "yyyy"));
      }
    ],
    [
      "another head",
      (file) => {
        fs.writeFileSync(file, onDisk(file).replace("aaaa", "bbbb") + higher);
      }
    ],
    [
      "another brink",
      (file) => {
        fs.writeFileSync(file, onDisk(file).replace('zzzz"', 'yyyy"') + higher);
      }
    ],
    [
      "a line with no seq",
      (file) => {
        fs.appendFileSync(file, JSON.stringify(event("ev_hand")) + "\n");
      }
    ],
    [
      "a seq not above the last",
      (file) => {
        fs.appendFileSync(file, JSON.stringify(event("ev_old", { seq: 2 })) + "\n");
      }
    ]
  ];
  for (const [name, change] of changes) {
    const { file, log, open } = setup(t);
    log.append(REVIEW, [event("ev_1", { pad: "a".repeat(400) }), event("ev_2", { pad: "z".repeat(400) })]);
    const reader = open();
    reader.since(REVIEW, 0);
    assert.equal(reader.epoch(REVIEW), 0, name);
    const at = new Date(NOW);
    fs.utimesSync(file, at, at);
    reader.since(REVIEW, 0);
    const moved = reader.epoch(REVIEW);
    change(file);
    assert.deepEqual(reader.since(REVIEW, 0), open().since(REVIEW, 0), name);
    assert.equal(reader.epoch(REVIEW), moved + 1, name);
    assert.deepEqual(reader.read(REVIEW), open().read(REVIEW), name);
    assert.ok(reader.currentSeq(REVIEW) >= 2, name);
  }
});

test("a rewrite that a read notices still moves the epoch the next poll sees", (t) => {
  const { file, log } = setup(t);
  log.append(REVIEW, [event("ev_1"), event("ev_2")]);
  log.since(REVIEW, 0);
  fs.writeFileSync(file, String(lines(file)[0]) + "\n");
  assert.deepEqual(ids(log.read(REVIEW)), ["ev_1"]);
  assert.equal(log.epoch(REVIEW), 1);
  assert.deepEqual(log.since(REVIEW, 2), []);
  assert.equal(log.append(REVIEW, event("ev_3")).seq, 3);
});

test("a log that is not there reads as empty", (t) => {
  const { log } = setup(t);
  assert.deepEqual(log.read(REVIEW), []);
  assert.deepEqual(log.since(REVIEW, 0), []);
  assert.equal(log.epoch(REVIEW), 0);
  assert.equal(log.currentSeq(REVIEW), 0);
});
