/*
 * read-when: A test of what lahe session list counts, or of what it reads to count it, fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { parseSession } from "../../../../src/cli/session/session-args.ts";
import { rowLine, sessionRows } from "../../../../src/cli/session/session-rows.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { project } from "../../../../src/server/store/review-projection.ts";
import { eventsPath, reviewJsonPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";
import type { World } from "../status/rig.ts";

function writeReviewJson(w: World, id: string, mtimeSeconds: number): void {
  const file = reviewJsonPath(w.dir, id);
  fs.writeFileSync(file, JSON.stringify(project(id, createEventLog({ dir: w.dir }).read(id))));
  fs.utimesSync(file, mtimeSeconds, mtimeSeconds);
}

test("list reads review.json when the log is no newer, and the log when it is", (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "one");
  writeReviewJson(w, "r1", 2000000000);
  w.item("r1", "c2", "two");
  fs.utimesSync(eventsPath(w.dir, "r1"), 1900000000, 1900000000);
  assert.equal(sessionRows({ dir: w.dir, nowMs: Date.now() })[0]?.unanswered_ready, 1);
  fs.utimesSync(eventsPath(w.dir, "r1"), 2100000000, 2100000000);
  const row = sessionRows({ dir: w.dir, nowMs: Date.now() })[0];
  assert.equal(row?.unanswered_ready, 2);
  assert.ok(row);
  assert.match(rowLine(row, Date.now()), /^s1 {2}open {2}handoff 0 {2}reviews 1 {2}unanswered 2 {2}/);
});

test("the options are read into one shape for each action", () => {
  assert.deepEqual(parseSession(["list", "--json"]), { state: "ok", args: { action: "list", json: true, stateDir: null } });
  assert.deepEqual(parseSession(["close", "--help"]), { state: "help" });
  assert.deepEqual(parseSession(["name", "s1", ""]), { state: "ok", args: { action: "name", id: "s1", name: "", stateDir: null } });
  assert.equal(parseSession(["close", "s1", "--name", "x"]).state, "bad");
});
