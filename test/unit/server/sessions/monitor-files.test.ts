/*
 * read-when: Changing src/server/sessions/monitor-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createMonitorFiles } from "../../../../src/server/sessions/monitor-files.ts";

const AT = "2026-01-02T03:04:05.000Z";

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-monitor-files-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const files = createMonitorFiles({ dir, now: () => AT });
  const file = (name: string) => path.join(dir, "agent-sessions", "s_one", name);
  const plant = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  return { files, file, plant };
}

test("a heartbeat holds this process, revision 0 and now, unless told otherwise", (t) => {
  const { files, file } = setup(t);
  assert.deepEqual(files.writeMonitor("s_one"), { pid: process.pid, handoff_rev: 0, at: AT });
  assert.equal(fs.readFileSync(file("monitor.json"), "utf8"), JSON.stringify({ pid: process.pid, handoff_rev: 0, at: AT }, null, 2) + "\n");
  assert.equal(fs.statSync(file("monitor.json")).mode & 0o777, 0o600);
  const full = { pid: 12, handoff_rev: 3, at: "2026-05-05T00:00:00.000Z", primary: "s_two", codex_thread: "thread" };
  assert.deepEqual(files.writeMonitor("s_one", full), full);
  assert.deepEqual(files.readMonitor("s_one"), full);
  assert.deepEqual(files.writeMonitor("s_one", { primary: "../x" }), { pid: process.pid, handoff_rev: 0, at: AT });
});

test("a missing or unreadable file is null, and a field of the wrong type is left out", (t) => {
  const { files, plant } = setup(t);
  assert.equal(files.readMonitor("s_one"), null);
  assert.equal(files.readActivity("s_one"), null);
  assert.equal(files.readDelivered("s_one"), null);
  for (const text of ["", "not json", "null", "7", "[1]"]) {
    plant("monitor.json", text);
    plant("activity.json", text);
    plant("delivered.json", text);
    assert.deepEqual([files.readMonitor("s_one"), files.readActivity("s_one"), files.readDelivered("s_one")], [null, null, null], text);
  }
  plant("monitor.json", JSON.stringify({ pid: "12", handoff_rev: null, at: 5, primary: [], codex_thread: 1 }));
  plant("activity.json", JSON.stringify({ at: 5 }));
  assert.deepEqual(files.readMonitor("s_one"), {});
  assert.deepEqual(files.readActivity("s_one"), {});
  plant("delivered.json", JSON.stringify({ handoff_rev: "1", keys: [] }));
  assert.equal(files.readDelivered("s_one"), null);
  plant("delivered.json", JSON.stringify({ handoff_rev: 1, keys: "a" }));
  assert.equal(files.readDelivered("s_one"), null);
  plant("delivered.json", JSON.stringify({ handoff_rev: 1, keys: ["a", 2, "b"] }));
  assert.deepEqual(files.readDelivered("s_one"), { handoff_rev: 1, keys: ["a", "b"] });
});

test("a monitor removes its own heartbeat and never another's", (t) => {
  const { files, file } = setup(t);
  assert.equal(files.clearMonitor("s_one"), false);
  files.writeMonitor("s_one", { pid: 12 });
  assert.equal(files.clearMonitor("s_one", { pid: 13 }), false);
  assert.ok(fs.existsSync(file("monitor.json")));
  assert.equal(files.clearMonitor("s_one", { pid: 12 }), true);
  assert.ok(!fs.existsSync(file("monitor.json")));
  files.writeMonitor("s_one", { pid: 12 });
  assert.equal(files.clearMonitor("s_one"), true);
});

test("a heartbeat that cannot be removed is reported as not removed", (t) => {
  const { files } = setup(t);
  files.writeMonitor("s_one", { pid: 12 });
  const remove = t.mock.method(fs, "rmSync", () => {
    throw new Error("busy");
  });
  assert.equal(files.clearMonitor("s_one"), false);
  remove.mock.restore();
});

test("the printed list is replaced, and keeps only keys that are text", (t) => {
  const { files, file } = setup(t);
  files.writeDelivered("s_one", { handoff_rev: 2, keys: ["r/c/1"] });
  const written: unknown = JSON.parse('{"keys": ["r/c/2", 4, null]}');
  assert.ok(typeof written === "object" && written !== null);
  assert.deepEqual(Reflect.apply(files.writeDelivered.bind(files), undefined, ["s_one", written]), { handoff_rev: 0, keys: ["r/c/2"] });
  assert.equal(fs.readFileSync(file("delivered.json"), "utf8"), JSON.stringify({ handoff_rev: 0, keys: ["r/c/2"] }, null, 2) + "\n");
  assert.deepEqual(files.writeDelivered("s_one", {}), { handoff_rev: 0, keys: [] });
});

test("a command leaves its time, and a failure to leave it is null", (t) => {
  const { files } = setup(t);
  assert.deepEqual(files.touchActivity("s_one"), { at: AT });
  assert.deepEqual(files.readActivity("s_one"), { at: AT });
  assert.equal(files.touchActivity("../nope"), null);
});
