/*
 * read-when: Changing what helper.log holds or how one note is repeated, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { LOG_NOTE_CAP, createHelperLog, createNoteOnce } from "../../../../src/server/store/helper-log.ts";

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-helper-log-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function logged(dir: string): string {
  return fs.readFileSync(path.join(dir, "helper.log"), "utf8");
}

function collecting(): { lines: string[]; helperLog: (line: string) => void } {
  const lines: string[] = [];
  return { lines, helperLog: (line) => lines.push(line) };
}

test("one call writes one owner-only line, stamped, returned and passed on", (t) => {
  const dir = path.join(tempDir(t), "state");
  const heard: string[] = [];
  const write = createHelperLog({ dir, onLine: (line) => heard.push(line) });
  const line = write("serving", Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(line, "2026-01-02T03:04:05.000Z serving\n");
  assert.equal(logged(dir), line);
  assert.deepEqual(heard, [line]);
  assert.equal(fs.statSync(path.join(dir, "helper.log")).mode & 0o777, 0o600);
  assert.match(write("later", NaN), /^\d{4}-\d\d-\d\dT[\d:.]+Z later\n$/);
});

test("a symlinked helper.log is refused", (t) => {
  const dir = tempDir(t);
  const outside = path.join(dir, "outside");
  fs.writeFileSync(outside, "");
  fs.symlinkSync(outside, path.join(dir, "helper.log"));
  assert.throws(() => createHelperLog({ dir })("x"), /refusing to follow a symlink/);
  assert.equal(fs.readFileSync(outside, "utf8"), "");
});

test("a newline in a logged value cannot forge a second log line", (t) => {
  const dir = tempDir(t);
  const evil = "rev\n2026-01-01T00:00:00.000Z FORGED refused check=token\r\u0000\u007f\u0085\u009f";
  createHelperLog({ dir })("review " + evil + " created");
  const lines = logged(dir).split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0]?.endsWith("review rev\\x0a2026-01-01T00:00:00.000Z FORGED refused check=token\\x0d\\x00\\x7f\\x85\\x9f created"));
});

test("an over-long logged value is capped at 4000 characters, counted after escaping", (t) => {
  const dir = tempDir(t);
  const line = createHelperLog({ dir })("\n".repeat(2000), 0);
  assert.equal(line, "1970-01-01T00:00:00.000Z " + "\\x0a".repeat(1000) + " [log line truncated]\n");
});

test("a note is said once per key, or as many times as asked", () => {
  for (const [repeats, times] of [
    [undefined, 1],
    [0, 1],
    [1.5, 1],
    [3, 3]
  ] as const) {
    const log = collecting();
    const note = createNoteOnce(log, "full", { repeats });
    for (let i = 0; i < 5; i += 1) note.say("key", "line");
    assert.equal(log.lines.length, times, String(repeats));
  }
});

test("past the cap one line says so and nothing more is written, not even a known key's repeats", () => {
  const log = collecting();
  const note = createNoteOnce(log, "the log is full", { repeats: 2 });
  for (let i = 0; i < LOG_NOTE_CAP; i += 1) note.say("key " + String(i), "line");
  note.say("one too many", "line");
  note.say("key 0", "line");
  note.say("another", "line");
  assert.equal(log.lines.length, LOG_NOTE_CAP + 1);
  assert.equal(log.lines.at(-1), "the log is full");
});

test("with no log, or one that throws, a note does nothing", () => {
  createNoteOnce(null, "full").say("key", "line");
  const broken = {
    helperLog: () => {
      throw new Error("disk full");
    }
  };
  createNoteOnce(broken, "full").say("key", "line");
});
