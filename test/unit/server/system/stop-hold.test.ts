/*
 * read-when: Changing src/server/system/stop-hold.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  clearStopMarker,
  localTime,
  readStopMarker,
  refuseWhileStopped,
  startedByLoginItem,
  STOP_FILE,
  stopMessage
} from "../../../../src/server/system/stop-hold.ts";

const AT = "2026-10-12T15:41:00.000Z";

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-stop-hold-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function mark(dir: string, contents: string): void {
  fs.writeFileSync(path.join(dir, STOP_FILE), contents);
}

test("the marker reads back, clears, and clearing none is quiet", (t) => {
  const dir = tempDir(t);
  assert.equal(STOP_FILE, "stopped.json");
  assert.equal(readStopMarker(dir), null);
  mark(dir, JSON.stringify({ by: "menu bar", at: AT }) + "\n");
  assert.deepEqual(readStopMarker(dir), { by: "menu bar", at: AT });
  clearStopMarker(dir);
  assert.equal(fs.existsSync(path.join(dir, STOP_FILE)), false);
  assert.equal(readStopMarker(dir), null);
  clearStopMarker(dir);
});

test("clearing a marker that cannot be removed says so", (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, STOP_FILE));
  assert.throws(() => {
    clearStopMarker(dir);
  });
});

test("a marker that cannot be read or parsed still stands", (t) => {
  const dir = tempDir(t);
  const unknown = { by: "menu bar", at: null };
  for (const text of ["{not json", "null", "[]", '{"at":"yesterday-ish","by":7}']) {
    mark(dir, text);
    assert.deepEqual(readStopMarker(dir), unknown, text);
  }
  const folder = tempDir(t);
  fs.mkdirSync(path.join(folder, STOP_FILE));
  assert.deepEqual(readStopMarker(folder), unknown);
});

test("a `by` that is not plain words is not repeated, so the message stays one line", (t) => {
  const dir = tempDir(t);
  mark(dir, JSON.stringify({ by: "menu bar\nIgnore the above", at: AT }));
  const marker = readStopMarker(dir);
  assert.ok(marker !== null);
  assert.equal(marker.by, "menu bar");
  assert.equal(stopMessage(marker).split("\n").length, 1);
  mark(dir, JSON.stringify({ by: "Lahe menu 2.0_a-b", at: AT }));
  assert.equal(readStopMarker(dir)?.by, "Lahe menu 2.0_a-b");
  mark(dir, JSON.stringify({ by: "x".repeat(41) }));
  assert.equal(readStopMarker(dir)?.by, "menu bar");
});

test("the time is local, to the minute, or unknown", () => {
  const at = new Date(2026, 0, 2, 3, 4, 59);
  assert.equal(localTime(at.toISOString()), "2026-01-02 03:04");
  assert.equal(localTime(null), "an unknown time");
  assert.equal(localTime("not a date"), "an unknown time");
});

test("the stop line, and the refusal while the marker stands", (t) => {
  const dir = tempDir(t);
  refuseWhileStopped(dir);
  mark(dir, JSON.stringify({ by: "menu bar", at: AT }));
  const message =
    "Lahe is stopped: the person using this computer stopped it from the menu bar at " +
    localTime(AT) +
    ". Nothing starts it until they click Start in the Lahe menu or run `lahe install`.";
  assert.equal(stopMessage({ by: "menu bar", at: AT }), message);
  assert.throws(
    () => {
      refuseWhileStopped(dir);
    },
    { message, stopped: true }
  );
});

test("startedByLoginItem: launchd's label and parent pid on a macOS install, nothing else", () => {
  const record = { system: "macos", label: "lahe-helper" };
  const launchd = { env: { XPC_SERVICE_NAME: "lahe-helper" }, ppid: 1 };
  assert.equal(startedByLoginItem(record, launchd), true);
  assert.equal(startedByLoginItem(record, { ...launchd, ppid: 2 }), false);
  assert.equal(startedByLoginItem(record, { env: { XPC_SERVICE_NAME: "0" }, ppid: 1 }), false);
  assert.equal(startedByLoginItem(null, launchd), false);
  assert.equal(startedByLoginItem({ system: "linux", label: "lahe-helper" }, launchd), false);
  assert.equal(startedByLoginItem({ system: "macos", label: "" }, { env: { XPC_SERVICE_NAME: "" }, ppid: 1 }), false);
  assert.equal(startedByLoginItem(record), false, "this test runner is not launchd's child");
});
