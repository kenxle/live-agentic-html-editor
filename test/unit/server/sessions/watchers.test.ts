/*
 * read-when: Changing src/server/sessions/watchers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { setImmediate as turn, setTimeout as pause } from "node:timers/promises";
import { createWatchers } from "../../../../src/server/sessions/watchers.ts";
import type { ProbeResult } from "../../../../src/server/sessions/watchers.ts";

const FILE = "/nowhere/wake.log";
const HELD: ProbeResult = { listening: true, supported: true };
const FREE: ProbeResult = { listening: false, supported: true };
const UNKNOWN: ProbeResult = { listening: null, supported: true };

interface Scripted {
  readonly probe: () => Promise<ProbeResult>;
  readonly asked: () => number;
}

function scripted(...results: readonly (ProbeResult | Error)[]): Scripted {
  let count = 0;
  return {
    probe: () => {
      const next = results[Math.min(count, results.length - 1)];
      count += 1;
      if (next === undefined || next instanceof Error) return Promise.reject(next ?? new Error("no result"));
      return Promise.resolve(next);
    },
    asked: () => count
  };
}

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-watchers-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("the first ask never waits, and the answer is there once the probe settles", async () => {
  const fake = scripted(HELD);
  const watchers = createWatchers({ probe: fake.probe, now: () => 1000 });
  assert.equal(watchers.listening(FILE), null);
  await turn();
  assert.equal(watchers.listening(FILE), true);
  assert.equal(fake.asked(), 1);
  assert.equal(watchers.listening(""), null);
  await turn();
  assert.equal(fake.asked(), 1);
});

test("an answer lasts 15 seconds, and the ask after that still answers it while it looks again", async () => {
  let clock = 1000;
  const fake = scripted(FREE, HELD);
  const watchers = createWatchers({ probe: fake.probe, now: () => clock });
  await watchers.refresh(FILE);
  clock += 14999;
  assert.equal(watchers.listening(FILE), false);
  await turn();
  assert.equal(fake.asked(), 1);
  clock += 1;
  assert.equal(watchers.listening(FILE), false);
  await turn();
  assert.equal(fake.asked(), 2);
  assert.equal(watchers.listening(FILE), true);
});

test("after cannot tell, the next look waits four times as long", async () => {
  let clock = 1000;
  const fake = scripted(UNKNOWN, FREE, FREE);
  const watchers = createWatchers({ probe: fake.probe, now: () => clock, ttlMs: 10 });
  await watchers.refresh(FILE);
  clock += 10;
  watchers.listening(FILE);
  await turn();
  assert.equal(fake.asked(), 1);
  clock += 30;
  watchers.listening(FILE);
  await turn();
  assert.equal(fake.asked(), 2);
  clock += 10;
  watchers.listening(FILE);
  await turn();
  assert.equal(fake.asked(), 3);
});

test("asks made while a probe runs share it", async () => {
  const fake = scripted(HELD);
  const watchers = createWatchers({ probe: fake.probe });
  const first = watchers.refresh(FILE);
  watchers.listening(FILE);
  const second = watchers.refresh(FILE);
  assert.equal(second, first);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(fake.asked(), 1);
});

test("a probe that fails answers cannot tell, never nobody, and is asked again", async () => {
  let clock = 1000;
  const fake = scripted(HELD, new Error("boom"), FREE);
  const watchers = createWatchers({ probe: fake.probe, now: () => clock, ttlMs: 10 });
  assert.equal(await watchers.refresh(FILE), true);
  assert.equal(await watchers.refresh(FILE), null);
  clock += 40;
  assert.equal(watchers.listening(FILE), null);
  await turn();
  assert.equal(fake.asked(), 3);
  assert.equal(watchers.listening(FILE), false);
});

test("a probe that cannot run is asked once and then left alone", async () => {
  const fake = scripted({ listening: null, supported: false });
  const watchers = createWatchers({ probe: fake.probe, now: () => 1000, ttlMs: 0 });
  assert.equal(watchers.unsupported(), false);
  assert.equal(watchers.listening(FILE), null);
  await watchers.refresh(FILE);
  assert.equal(watchers.unsupported(), true);
  assert.equal(watchers.listening(FILE), null);
  assert.equal(await watchers.refresh(FILE), null);
  assert.equal(fake.asked(), 1);
});

test("the default probe answers off a real tail, through lsof with a 15 second limit", async (t) => {
  const file = path.join(tempDir(t), "wake.log");
  fs.writeFileSync(file, "");
  const spy = t.mock.method(childProcess, "execFile");
  const watchers = createWatchers();
  assert.equal(watchers.listening(file), null);
  assert.equal(await watchers.refresh(file), false);
  const call: readonly unknown[] = spy.mock.calls[0]?.arguments ?? [];
  assert.deepEqual(call.slice(0, 3), ["lsof", ["-t", "--", file], { timeout: 15000, windowsHide: true }]);

  const tail = childProcess.spawn("tail", ["-n", "0", "-f", file], { stdio: "ignore" });
  try {
    let answer = await watchers.refresh(file);
    for (let tries = 0; answer !== true && tries < 200; tries += 1) {
      await pause(50);
      answer = await watchers.refresh(file);
    }
    assert.equal(answer, true);
    assert.equal(watchers.listening(file), true);
  } finally {
    tail.kill();
  }
});

test("a machine with no lsof cannot be asked, and is asked once", async (t) => {
  const empty = tempDir(t);
  const saved = process.env["PATH"];
  process.env["PATH"] = empty;
  t.after(() => {
    process.env["PATH"] = saved;
  });
  const watchers = createWatchers();
  assert.equal(await watchers.refresh(path.join(empty, "wake.log")), null);
  assert.equal(watchers.unsupported(), true);
});
