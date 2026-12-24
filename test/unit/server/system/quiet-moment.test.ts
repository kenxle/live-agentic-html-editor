/*
 * read-when: Changing src/server/system/quiet-moment.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { waitForQuiet } from "../../../../src/server/system/quiet-moment.ts";

const START = Date.UTC(2026, 0, 1);

type WriteLog = (review: string, atMs: number) => void;

interface Rig {
  readonly dir: string;
  readonly now: () => number;
  readonly waits: number[];
  readonly writeLog: WriteLog;
  readonly wait: (ms: number) => Promise<void>;
}

function rig(t: TestContext, onWait: (write: WriteLog, clock: number) => void = () => undefined): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-quiet-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let clock = START;
  const waits: number[] = [];
  const writeLog: WriteLog = (review, atMs) => {
    const folder = path.join(dir, "reviews", review);
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, "events.jsonl");
    fs.writeFileSync(file, "");
    fs.utimesSync(file, atMs / 1000, atMs / 1000);
  };
  const wait = (ms: number): Promise<void> => {
    waits.push(ms);
    clock += ms;
    onWait(writeLog, clock);
    return Promise.resolve();
  };
  return { dir, now: () => clock, waits, writeLog, wait };
}

test("no reviews, or a review with no log, is quiet at once", async (t) => {
  const r = rig(t);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait, maxMs: 0 }), true);
  fs.mkdirSync(path.join(r.dir, "reviews", "r1"), { recursive: true });
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait, maxMs: 0 }), true);
  assert.deepEqual(r.waits, []);
});

test("an old log is quiet with no wait", async (t) => {
  const r = rig(t);
  r.writeLog("r1", START - 2000);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait }), true);
  assert.deepEqual(r.waits, []);
});

test("it looks again when the newest write could have gone quiet", async (t) => {
  const r = rig(t);
  r.writeLog("r1", START - 9000);
  r.writeLog("r2", START - 500);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait }), true);
  assert.deepEqual(r.waits, [1500]);
});

test("a log written at every look is five waits of the window, then no", async (t) => {
  const r = rig(t, (write, clock) => {
    write("r1", clock);
  });
  r.writeLog("r1", START);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait }), false);
  assert.deepEqual(r.waits, [2000, 2000, 2000, 2000, 2000]);
});

test("after the first look it looks again at the newest logs only, however many there are", async (t) => {
  const looks: number[] = [];
  const r = rig(t, () => {
    looks.push(stats.mock.callCount());
  });
  for (let i = 0; i < 120; i += 1) r.writeLog("old" + String(i), START - 100000 - i);
  r.writeLog("busy", START);
  const stats = t.mock.method(fs, "statSync");
  assert.equal(await waitForQuiet(r.dir, { quietMs: 60000, maxMs: 100000, now: r.now, wait: r.wait }), true);
  assert.deepEqual(looks, [121]);
  assert.equal(stats.mock.callCount(), 121 + 50);
});

test("a log that is written while it waits is seen at the next look", async (t) => {
  let written = false;
  const r = rig(t, (write, clock) => {
    if (!written) write("quiet", clock);
    written = true;
  });
  r.writeLog("quiet", START - 9000);
  r.writeLog("busy", START - 1000);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait }), true);
  assert.deepEqual(r.waits, [1000, 2000]);
});

test("a wait is at least a tenth of a second and never past the limit", async (t) => {
  const r = rig(t);
  r.writeLog("r1", START - 1990);
  assert.equal(await waitForQuiet(r.dir, { now: r.now, wait: r.wait }), true);
  assert.deepEqual(r.waits, [100]);

  const s = rig(t);
  s.writeLog("r1", START);
  assert.equal(await waitForQuiet(s.dir, { quietMs: 60000, maxMs: 100, now: s.now, wait: s.wait }), false);
  assert.deepEqual(s.waits, [100]);
  assert.equal(await waitForQuiet(s.dir, { quietMs: 60000, maxMs: 40, now: s.now, wait: s.wait }), false);
  assert.deepEqual(s.waits, [100, 40]);
});

test("with no clock or wait passed in, it uses the machine's", async (t) => {
  const r = rig(t);
  r.writeLog("r1", Date.now() - 120000);
  assert.equal(await waitForQuiet(r.dir, { quietMs: 60000, maxMs: 0 }), true);
});
