/*
 * read-when: Changing src/server/store/ready-file.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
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
    always_on: false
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
