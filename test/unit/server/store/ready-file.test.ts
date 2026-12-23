/*
 * read-when: Changing src/server/store/ready-file.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createReadyFile, READY_SAVE_MS } from "../../../../src/server/store/ready-file.ts";
import type { ReadyReview } from "../../../../src/server/store/ready-file.ts";

interface Rig {
  readonly dir: string;
  readonly file: string;
  readonly reviews: ReadyReview[];
  readonly lines: string[];
  readonly ready: ReturnType<typeof createReadyFile>;
  writes(): number;
  text(): string;
}

function rig(t: TestContext): Rig {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-ready-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const reviews: ReadyReview[] = [{ id: "r1", token: "t1", origins: ["null"] }];
  const lines: string[] = [];
  const ready = createReadyFile({ dir, log: { helperLog: (line) => lines.push(line) }, reviews: () => reviews });
  const spy = t.mock.method(fs, "writeFileSync");
  const file = path.join(dir, "service.json");
  return {
    dir,
    file,
    reviews,
    lines,
    ready,
    writes: () => spy.mock.calls.filter((call) => String(call.arguments[0]).includes("service.json")).length,
    text: () => fs.readFileSync(file, "utf8")
  };
}

const DETAILS = { port: 7817, started_at: "2026-12-19T00:00:00.000Z", pages: { port: 1483 }, always_on: false, install: null };

test("nothing is written before the first write, which holds today's keys, owner-only", (t) => {
  const r = rig(t);
  r.ready.now();
  r.ready.soon();
  t.mock.timers.tick(READY_SAVE_MS);
  assert.equal(r.writes(), 0);
  assert.equal(r.ready.port(), null);
  r.ready.write(DETAILS);
  assert.equal(r.ready.port(), 7817);
  const expected = {
    port: 7817,
    pid: process.pid,
    started_at: DETAILS.started_at,
    api: "v1",
    service_contract: 17,
    reviews: { r1: { token: "t1", origins: ["null"], agent_session_id: "legacy" } },
    pages: { port: 1483 },
    always_on: false,
    state_dir: fs.realpathSync(r.dir)
  };
  const got: unknown = JSON.parse(r.text());
  assert.deepEqual(Object.keys(got ?? {}), Object.keys(expected));
  assert.ok(r.text().includes('"agent_session_id": "legacy"'));
  assert.equal(fs.statSync(r.file).mode & 0o777, 0o600);
});

test("a review the server comes to hold is in the file when now returns", (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  r.reviews.push({ id: "r2", token: "t2", origins: [], agent_session_id: "s1" });
  r.ready.now();
  assert.ok(r.text().includes('"t2"'));
});

function change(r: Rig, id: string): void {
  r.reviews.push({ id, token: "t-" + id, origins: ["http://" + id + ".test"] });
  r.ready.soon();
}

test("the changes of one request are one write, made before the request is answered", async (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  const before = r.writes();
  change(r, "r2");
  change(r, "r3");
  change(r, "r4");
  await Promise.resolve();
  assert.equal(r.writes(), before + 1);
  assert.ok(r.text().includes("http://r4.test"));
  t.mock.timers.tick(5000);
  assert.equal(r.writes(), before + 1);
});

test("more changes within that second wait, and are one write when it ends", async (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  change(r, "r2");
  await Promise.resolve();
  const before = r.writes();
  t.mock.timers.tick(300);
  change(r, "r3");
  await Promise.resolve();
  t.mock.timers.tick(300);
  change(r, "r4");
  await Promise.resolve();
  t.mock.timers.tick(399);
  assert.equal(r.writes(), before);
  t.mock.timers.tick(1);
  assert.equal(r.writes(), before + 1);
  assert.ok(r.text().includes("http://r4.test"));
  t.mock.timers.tick(5000);
  change(r, "r5");
  await Promise.resolve();
  assert.equal(r.writes(), before + 2, "a second later the next change is written at once");
});

test("a full disk is one log line, and the next change writes the file", async (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  const real = fs.writeFileSync;
  let full = true;
  t.mock.method(fs, "writeFileSync", (file: fs.PathOrFileDescriptor, data: string, more?: fs.WriteFileOptions) => {
    if (full) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    real(file, data, more);
  });
  r.reviews.push({ id: "r2", token: "t2", origins: [] });
  r.ready.now();
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0] ?? "", /service\.json.*ENOSPC/);
  full = false;
  r.ready.soon();
  await Promise.resolve();
  assert.ok(r.text().includes('"t2"'));
});

test("stop writes what is waiting, and nothing when nothing is", async (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  const before = r.writes();
  r.ready.stop();
  assert.equal(r.writes(), before);
  r.ready.soon();
  r.ready.stop();
  assert.equal(r.writes(), before + 1);
  await Promise.resolve();
  t.mock.timers.tick(5000);
  assert.equal(r.writes(), before + 1);
});

test("stop writes over no other server's file, and makes no folder that is gone", (t) => {
  const r = rig(t);
  r.ready.write(DETAILS);
  r.ready.soon();
  fs.writeFileSync(r.file, JSON.stringify({ pid: process.pid + 1 }));
  assert.equal(r.ready.superseded(), true);
  r.ready.stop();
  assert.ok(!r.text().includes("t1"));
  r.ready.soon();
  fs.rmSync(r.dir, { recursive: true });
  r.ready.stop();
  r.ready.now();
  assert.equal(fs.existsSync(r.dir), false);
});

const ID = "state-id-of-this-server";

function gone(): number {
  return spawnSync(process.execPath, ["-e", ""]).pid;
}

function running(t: TestContext): Rig {
  const r = rig(t);
  fs.writeFileSync(path.join(r.dir, "state-id"), ID + "\n");
  r.ready.write(DETAILS);
  return r;
}

const FAULTS: readonly (readonly [string, (r: Rig) => void])[] = [
  ["torn", (r) => { fs.writeFileSync(r.file, r.text().slice(0, 60)); }],
  ["torn", (r) => { fs.writeFileSync(r.file, ""); }],
  ["missing", (r) => { fs.rmSync(r.file); }],
  ["naming a process that is gone", (r) => { fs.writeFileSync(r.file, JSON.stringify({ port: 7817, pid: gone(), started_at: DETAILS.started_at })); }],
  ["naming a process that is gone", (r) => { fs.writeFileSync(r.file, JSON.stringify({ pid: gone() })); }]
];

for (const [index, [what, harm]] of FAULTS.entries()) {
  test("mend writes the file again when it is " + what + " (" + String(index + 1) + ")", (t) => {
    const r = running(t);
    const whole = r.text();
    r.ready.mend(ID);
    harm(r);
    const before = r.writes();
    r.ready.mend(ID);
    r.ready.mend(ID);
    assert.equal(r.text(), whole);
    assert.equal(r.writes(), before + 1);
    assert.deepEqual(r.lines, ["service.json was " + what + ", so it was written again"]);
  });
}

test("mend leaves the file of another process that is there, whole or not, until that process is gone", (t) => {
  const r = running(t);
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => other.kill("SIGKILL"));
  for (const theirs of [{ port: 1, pid: other.pid, started_at: DETAILS.started_at }, { pid: other.pid }]) {
    fs.writeFileSync(r.file, JSON.stringify(theirs));
    r.ready.mend(ID);
    r.ready.mend(ID);
    assert.equal(r.text(), JSON.stringify(theirs));
  }
  assert.deepEqual(r.lines, []);
  t.mock.method(process, "kill", () => {
    throw Object.assign(new Error("no such process"), { code: "ESRCH" });
  });
  r.ready.mend(ID);
  assert.deepEqual(r.lines, ["service.json was naming a process that is gone, so it was written again"]);
});

test("mend writes nothing into a folder that is not this server's any more, or before the server is ready", (t) => {
  const r = running(t);
  fs.rmSync(r.file);
  r.ready.mend(null);
  fs.writeFileSync(path.join(r.dir, "state-id"), "another\n");
  r.ready.mend(ID);
  fs.rmSync(path.join(r.dir, "state-id"));
  r.ready.mend(ID);
  assert.equal(fs.existsSync(r.file), false);
  const early = createReadyFile({ dir: r.dir, log: { helperLog: (line) => r.lines.push(line) }, reviews: () => [] });
  fs.writeFileSync(path.join(r.dir, "state-id"), ID);
  early.mend(ID);
  assert.equal(fs.existsSync(r.file), false);
  assert.deepEqual(r.lines, []);
});

test("mend leaves a file it cannot read, which is not a file that is torn", (t) => {
  const r = running(t);
  fs.rmSync(r.file);
  fs.mkdirSync(r.file);
  r.ready.mend(ID);
  assert.deepEqual(r.lines, []);
  assert.equal(fs.statSync(r.file).isDirectory(), true);
});

test("a file that is as it was costs one look and no read, however many reviews it names", (t) => {
  const r = running(t);
  r.ready.mend(ID);
  const looks = t.mock.method(fs, "statSync");
  const reads = t.mock.method(fs, "readFileSync");
  const before = r.writes();
  r.ready.mend(ID);
  assert.equal(looks.mock.callCount(), 1);
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(r.writes(), before);
});

test("a disk with no room is one line, and the file is written once there is room", (t) => {
  const r = running(t);
  const whole = r.text();
  fs.rmSync(r.file);
  const full = t.mock.method(fs, "renameSync", (from: string) => {
    throw Object.assign(new Error("ENOSPC: no space left on device, rename '" + from + "'"), { code: "ENOSPC" });
  });
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(15000);
    r.ready.mend(ID);
  }
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0] ?? "", /^could not write service\.json: ENOSPC/);
  full.mock.restore();
  r.ready.mend(ID);
  assert.equal(r.text(), whole);
  assert.equal(r.lines[1], "service.json was missing, so it was written again");
});
