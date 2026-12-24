/*
 * read-when: Changing src/server/sessions/monitor-holder.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { MONITOR } from "../../../../src/contract/agent-liveness.ts";
import { agentIsThere, monitorHolds, runningFor } from "../../../../src/server/sessions/monitor-holder.ts";
import type { Ran } from "../../../../src/server/sessions/monitor-holder.ts";

const NOW = Date.parse("2026-08-18T12:00:00.000Z");
const HOUR = 3600000;
const beat = (ageMs: number, rev = 0) => ({ pid: 4242, handoff_rev: rev, at: new Date(NOW - ageMs).toISOString() });

function holds(ageMs: number, ran: Ran, alive = true): number | null {
  return monitorHolds(beat(ageMs), 0, 1, { nowMs: NOW, alive: () => alive, bootedAtMs: 0, ranFor: () => ran });
}

test("a stale heartbeat, a dead pid, and an older rev are all overwritten rather than obeyed", () => {
  const options = { nowMs: NOW, alive: (pid: unknown) => pid === 4242, bootedAtMs: 0, ranFor: () => HOUR };
  assert.equal(monitorHolds(beat(1000), 0, 1, options), 4242, "a genuine duplicate");
  assert.equal(monitorHolds({ ...beat(1000), pid: 77 }, 0, 1, options), null, "a dead pid");
  assert.equal(monitorHolds(beat(1000), 1, 1, options), null, "a monitor from before a takeover");
  assert.equal(monitorHolds(beat(1000), 0, 4242, options), null, "our own pid");
  assert.equal(monitorHolds(beat(1000), 0, 1, { ...options, bootedAtMs: NOW - 500 }), null, "from before the computer started");
  assert.equal(monitorHolds(null, 0, 1, options), null);
  assert.equal(monitorHolds({ pid: 4242, handoff_rev: 0 }, 0, 1, options), null, "no time at all");
});

test("a live monitor holds its session however old its heartbeat", () => {
  assert.equal(holds(46000, 2 * HOUR), 4242);
  assert.equal(holds(HOUR, 2 * HOUR), 4242);
});

test("a program that began after the heartbeat was written only has the monitor's old number", () => {
  assert.equal(holds(60000, 50000), null);
  assert.equal(holds(60000, 59000), 4242, "ps counts whole seconds, so a close call is the monitor");
  assert.equal(holds(1000, "ended"), null, "it ended, and nobody has collected it yet");
});

test("where nobody can say how long a process runs, a heartbeat older than 45 seconds holds nothing", () => {
  assert.equal(holds(MONITOR.HEARTBEAT_FRESH_MS, "cannot-tell"), 4242);
  assert.equal(holds(MONITOR.HEARTBEAT_FRESH_MS + 1, "cannot-tell"), null);
});

test("a computer too slow to answer does not free the session", () => {
  assert.equal(holds(HOUR, "no-answer"), 4242);
});

test("an agent whose monitor is gone is not there because another program has its number", () => {
  const asked = (ageMs: number, ran: Ran, activityAgeMs: number | null = null): boolean =>
    agentIsThere(
      {
        read: () => ({ schema: 1, id: "s1", created_at: null, closed_at: null, handoff_rev: 0 }),
        readMonitor: () => ({ ...beat(ageMs), pid: process.pid }),
        readActivity: () => (activityAgeMs === null ? null : { at: new Date(NOW - activityAgeMs).toISOString() })
      },
      "s1",
      NOW,
      { bootedAtMs: 0, ranFor: () => ran }
    );
  assert.equal(asked(60000, 50000), false);
  assert.equal(asked(60000, 50000, 1000), true, "a command a second ago still says that it is there");
  assert.equal(asked(HOUR, 2 * HOUR), true, "a slow monitor");
  assert.equal(asked(HOUR, "no-answer"), true);
  assert.equal(asked(HOUR, "cannot-tell"), true, "a person is asked, when nobody can say");
});

test("the system says how long a process runs, and that one has ended", { skip: process.platform === "win32" }, async (t) => {
  const own = runningFor(process.pid);
  assert.ok(typeof own === "number" && Math.abs(own - process.uptime() * 1000) < 5000, String(own));
  assert.equal(runningFor(2 ** 22 + 1), "ended");
  const parent = childProcess.spawn("sh", ["-c", "sh -c 'exit 0' & echo $!; exec sleep 60"], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => parent.kill("SIGKILL"));
  const said: unknown[] = await once(parent.stdout, "data");
  const zombie = Number(String(said[0]).trim());
  for (let looks = 0; runningFor(zombie) !== "ended" && looks < 100; looks += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(runningFor(zombie), "ended", "a process that ended and was not collected");
});
