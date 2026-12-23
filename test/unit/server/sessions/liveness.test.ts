/*
 * read-when: Changing src/server/sessions/liveness.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import os from "node:os";
import { test } from "node:test";
import { AGENT_LIVENESS, MONITOR } from "../../../../src/contract/agent-liveness.ts";
import type { SessionRead } from "../../../../src/server/sessions/agent-sessions.ts";
import { handoffRev, isListening, livenessFrom, monitorAlive, pidAlive } from "../../../../src/server/sessions/liveness.ts";
import type { ListeningStore, LivenessInput } from "../../../../src/server/sessions/liveness.ts";
import type { Activity, Heartbeat } from "../../../../src/server/sessions/monitor-files.ts";

const NOW = Date.parse("2026-08-18T12:00:00.000Z");
const STATE = AGENT_LIVENESS.STATE;
const living = () => true;
const dead = () => false;

function agoMs(ms: number): string {
  return new Date(NOW - ms).toISOString();
}

function at(input: LivenessInput) {
  return livenessFrom({ session: { handoff_rev: 0 }, nowMs: NOW, bootedAtMs: 0, ...input });
}

const WAITING_ITEM = { unanswered: 1, oldestUnansweredAt: agoMs(360000) };

test("nothing waiting says nothing at all, however long the agent has been quiet", () => {
  const quiet = at({ listening: true, unanswered: 0, lastReplyAt: agoMs(46 * 60000) });
  assert.equal(quiet.state, STATE.NONE);
  const finished = at({
    listening: false,
    monitor: null,
    activity: { at: agoMs(6 * 3600000) },
    unanswered: 0,
    lastReplyAt: agoMs(6 * 3600000)
  });
  assert.equal(finished.state, STATE.NONE);
  assert.equal(finished.last_reply_at, agoMs(6 * 3600000), "still reported, just not said out loud");
});

test("working: something is waiting, and the agent has done something in the last few minutes", () => {
  const waiting = { listening: null, unanswered: 2, oldestUnansweredAt: agoMs(10 * 60000) };
  assert.equal(at({ ...waiting, activity: { at: agoMs(30000) } }).state, STATE.WORKING);
  assert.equal(at({ ...waiting, activity: null, lastReplyAt: agoMs(40000) }).state, STATE.WORKING);
  const stale = agoMs(AGENT_LIVENESS.ACTIVE_MS + 1000);
  assert.equal(at({ ...waiting, activity: { at: stale }, lastReplyAt: stale }).state, STATE.WAITING);
});

test("a footprint four minutes old is still an agent at work", () => {
  assert.equal(AGENT_LIVENESS.ACTIVE_MS, 600000);
  assert.equal(AGENT_LIVENESS.ACTIVE_MS, AGENT_LIVENESS.RECENT_COMMAND_MS);
  const thinking = at({ activity: { at: agoMs(4 * 60000) }, listening: false, unanswered: 1, oldestUnansweredAt: agoMs(4 * 60000) });
  assert.equal(thinking.state, STATE.WORKING);
});

test("waiting: items are waiting and nothing has come back", () => {
  const out = at({ ...WAITING_ITEM, listening: null, lastReplyAt: null });
  assert.equal(out.state, STATE.WAITING);
  assert.equal(out.oldest_unanswered_at, agoMs(360000));
  assert.equal(out.listening, null, "cannot tell is an answer, and it is this one");
});

test("no_agent: the machine can see that nothing is listening", () => {
  const out = at({ ...WAITING_ITEM, listening: false, monitor: null, activity: { at: agoMs(AGENT_LIVENESS.RECENT_COMMAND_MS + 60000) } });
  assert.equal(out.state, STATE.NO_AGENT);
  assert.equal(out.listening, false);
});

test("cannot tell is never turned into nobody", () => {
  const out = at({ listening: null, monitor: null, activity: null, unanswered: 1, oldestUnansweredAt: agoMs(600000) });
  assert.equal(out.state, STATE.WAITING);
  assert.equal(out.listening, null);
});

test("something holding the wake feed open counts as listening, which is the whole point", () => {
  const out = at({ ...WAITING_ITEM, listening: true, monitor: null, activity: null });
  assert.equal(out.listening, true);
  assert.equal(out.state, STATE.WAITING, "listening is not answering, so the wait still stands");
});

test("a heartbeat whose process is gone is not a heartbeat", () => {
  const beat = { pid: 424242, handoff_rev: 0, at: agoMs(5000) };
  const gone = at({ ...WAITING_ITEM, monitor: beat, listening: false, activity: null, pidAlive: dead });
  assert.equal(gone.state, STATE.NO_AGENT, "a dead pid does not hold off the alarm");
  assert.equal(gone.listening, false);
  const alive = at({ ...WAITING_ITEM, monitor: beat, listening: false, activity: null, pidAlive: living });
  assert.equal(alive.state, STATE.WAITING);
  assert.equal(alive.listening, true);
});

test("the heartbeat window is three of the monitor's own loops, and the rev still fences it", () => {
  const beat = (age: number) => ({ pid: 1, handoff_rev: 0, at: agoMs(age) });
  const ask = (age: number, alive: () => boolean) => at({ ...WAITING_ITEM, monitor: beat(age), listening: false, pidAlive: alive });
  assert.equal(MONITOR.HEARTBEAT_FRESH_MS, 45000);
  assert.equal(ask(MONITOR.HEARTBEAT_FRESH_MS - 1, living).listening, true);
  assert.equal(ask(MONITOR.HEARTBEAT_FRESH_MS, living).listening, true);
  const slow = ask(MONITOR.HEARTBEAT_FRESH_MS + 1, living);
  assert.equal(slow.listening, null, "slow is not gone");
  assert.equal(slow.state, STATE.WAITING);
  const killed = ask(MONITOR.HEARTBEAT_FRESH_MS + 1, dead);
  assert.equal(killed.listening, false);
  assert.equal(killed.state, STATE.NO_AGENT);

  const fenced = at({
    ...WAITING_ITEM,
    session: { handoff_rev: 1 },
    monitor: beat(1000),
    pidAlive: living,
    listening: false
  });
  assert.equal(fenced.listening, false);
  assert.equal(fenced.monitor_at, null);
  assert.equal(fenced.state, STATE.NO_AGENT);
});

test("with nobody seen and nothing run for ten minutes, only a dead or older monitor reads as nobody", () => {
  const quiet = { ...WAITING_ITEM, listening: false, activity: { at: agoMs(AGENT_LIVENESS.RECENT_COMMAND_MS + 1) } };
  for (const age of [46000, 2 * 3600000]) {
    const beat = { pid: 7, handoff_rev: 0, at: agoMs(age) };
    const slow = at({ ...quiet, monitor: beat, pidAlive: living });
    assert.deepEqual([slow.listening, slow.state], [null, STATE.WAITING], String(age));
    const killed = at({ ...quiet, monitor: beat, pidAlive: dead });
    assert.deepEqual([killed.listening, killed.state], [false, STATE.NO_AGENT], String(age));
    const older = at({ ...quiet, session: { handoff_rev: 1 }, monitor: beat, pidAlive: living });
    assert.equal(older.listening, false);
  }
  const unseen = at({ ...quiet, listening: null, monitor: null });
  assert.equal(unseen.listening, null);
});

test("a lahe command in the last few minutes holds off the no-agent wording", () => {
  const midBatch = at({ monitor: null, activity: { at: agoMs(240000) }, listening: false, unanswered: 1, oldestUnansweredAt: agoMs(300000) });
  assert.equal(midBatch.state, STATE.WORKING);
  assert.equal(midBatch.listening, true);
  assert.equal(midBatch.oldest_unanswered_at, agoMs(300000));
});

function presenceAt(input: LivenessInput) {
  return at({ pidAlive: living, listening: null, ...input }).presence;
}

test("presence: a live monitor heartbeat is listening, whatever the activity stamp says", () => {
  const monitor = { pid: 1, handoff_rev: 0, at: agoMs(1000) };
  assert.equal(presenceAt({ monitor }), AGENT_LIVENESS.PRESENCE.LISTENING);
  assert.equal(presenceAt({ monitor, activity: { at: agoMs(60 * 60 * 1000) } }), AGENT_LIVENESS.PRESENCE.LISTENING);
  assert.equal(presenceAt({ listening: true }), AGENT_LIVENESS.PRESENCE.LISTENING);
});

test("presence: no live monitor but a lahe command inside RECENT_COMMAND_MS is working, and exactly at the edge still is", () => {
  const old = { pid: 1, handoff_rev: 0, at: agoMs(MONITOR.HEARTBEAT_FRESH_MS + 1) };
  assert.equal(presenceAt({ monitor: old, pidAlive: dead, activity: { at: agoMs(1000) } }), AGENT_LIVENESS.PRESENCE.WORKING);
  assert.equal(presenceAt({ activity: { at: agoMs(AGENT_LIVENESS.RECENT_COMMAND_MS) } }), AGENT_LIVENESS.PRESENCE.WORKING);
});

test("presence: a live monitor process is listening, however old its heartbeat", () => {
  const monitor = { pid: 1, handoff_rev: 0, at: agoMs(2 * 3600000) };
  assert.equal(presenceAt({ monitor, bootedAtMs: Date.parse(agoMs(3 * 3600000)) }), AGENT_LIVENESS.PRESENCE.LISTENING);
});

test("presence: a heartbeat from before the computer started is not listening", () => {
  const monitor = { pid: 1, handoff_rev: 0, at: agoMs(2 * 3600000) };
  assert.equal(presenceAt({ monitor, bootedAtMs: Date.parse(agoMs(3600000)) }), AGENT_LIVENESS.PRESENCE.AWAY);
});

test("presence: the card and the queue agree on how long a command counts", () => {
  for (const [age, presence, listening] of [
    [AGENT_LIVENESS.RECENT_COMMAND_MS, AGENT_LIVENESS.PRESENCE.WORKING, true],
    [AGENT_LIVENESS.RECENT_COMMAND_MS + 1, AGENT_LIVENESS.PRESENCE.AWAY, null]
  ] as const) {
    const got = at({ pidAlive: living, listening: null, activity: { at: agoMs(age) } });
    assert.deepEqual([got.presence, got.listening], [presence, listening]);
  }
});

test("presence: a killed monitor's fresh heartbeat is not listening", () => {
  assert.equal(presenceAt({ monitor: { pid: 1, handoff_rev: 0, at: agoMs(1000) }, pidAlive: dead }), AGENT_LIVENESS.PRESENCE.AWAY);
});

test("the answer names the session, its name and where that came from, in one order", () => {
  const out = at({
    session: { handoff_rev: 0, name: " window ", name_source: "page" },
    sessionId: "s_one",
    stateDirFlagNeeded: true,
    oldestUnansweredItem: "r/c_1",
    listening: null
  });
  assert.deepEqual(Object.keys(out), [
    "state", "unanswered", "oldest_unanswered_at", "last_reply_at", "listening", "monitor_at", "activity_at",
    "presence", "oldest_unanswered_item", "session_id", "state_dir_flag_needed", "session_name", "session_name_from_page"
  ]);
  assert.deepEqual(
    [out.session_name, out.session_name_from_page, out.session_id, out.state_dir_flag_needed, out.oldest_unanswered_item],
    ["window", true, "s_one", true, "r/c_1"]
  );
  const bare = at({ session: null, sessionId: "", unanswered: -1 });
  assert.deepEqual([bare.session_name, bare.session_name_from_page, bare.session_id, bare.unanswered], [null, false, null, 0]);
  assert.equal(at({ unanswered: 1.5 }).unanswered, 0);
});

test("a process is alive only for a whole number above zero that the system knows", () => {
  assert.equal(pidAlive(process.pid), true);
  for (const pid of [0, -1, 1.5, "1", null, undefined, Number.NaN, 2 ** 31, 2 ** 40]) assert.equal(pidAlive(pid), false, String(pid));
});

test("a handoff revision is a whole number from zero, else zero", () => {
  assert.equal(handoffRev({ handoff_rev: 3 }), 3);
  for (const session of [null, undefined, {}, { handoff_rev: -1 }, { handoff_rev: "2" }, { handoff_rev: 1.5 }]) {
    assert.equal(handoffRev(session), 0, JSON.stringify(session));
  }
});

test("a monitor is alive when its heartbeat is of this revision and its process exists, whatever its age", () => {
  const beat = { pid: 9, handoff_rev: 2 };
  assert.equal(monitorAlive(beat, 2, living), true);
  assert.equal(monitorAlive(beat, 1, living), false);
  assert.equal(monitorAlive(beat, 2, dead), false);
  assert.equal(monitorAlive(null, 0, living), false);
  assert.equal(monitorAlive({ pid: process.pid, handoff_rev: 0 }, 0), true);
});

test("a heartbeat from before the computer started is nobody's, whatever has its process number now", () => {
  const beat = { pid: process.pid, handoff_rev: 0, at: agoMs(60000) };
  assert.equal(monitorAlive(beat, 0, living, NOW - 60001), true);
  assert.equal(monitorAlive(beat, 0, living, NOW - 59999), false);
  assert.equal(monitorAlive({ ...beat, at: "not a date" }, 0, living, NOW), true);
  assert.equal(at({ monitor: beat, listening: false, pidAlive: living, bootedAtMs: NOW - 60001 }).listening, null);
  assert.equal(at({ monitor: beat, listening: false, pidAlive: living, bootedAtMs: NOW - 59999 }).listening, false);
  assert.equal(isListening(store(OPEN, beat), "s_one", NOW, NOW - 60001), true);
  assert.equal(isListening(store(OPEN, beat), "s_one", NOW, NOW - 59999), false);
});

test("without being told, the computer's own start time is used", () => {
  const started = Date.now() - os.uptime() * 1000;
  const beat = (ms: number) => ({ pid: process.pid, handoff_rev: 0, at: new Date(ms).toISOString() });
  assert.equal(monitorAlive(beat(started - 3600000), 0), false);
  assert.equal(monitorAlive(beat(Date.now()), 0), true);
});

const OPEN: SessionRead = { schema: 1, id: "s_one", created_at: null, closed_at: null, handoff_rev: 0 };

function store(session: SessionRead | null, beat: Heartbeat | null, activity: Activity | null = null): ListeningStore {
  return { read: () => session, readMonitor: () => beat, readActivity: () => activity };
}

test("a command counts a two-hour-old monitor with a live process as listening", () => {
  const old = (pid: number, rev = 0) => ({ pid, handoff_rev: rev, at: agoMs(2 * 3600000) });
  assert.equal(isListening(store(OPEN, old(process.pid)), "s_one", NOW, 0), true);
  assert.equal(isListening(store(OPEN, old(0)), "s_one", NOW, 0), false);
  assert.equal(isListening(store({ ...OPEN, closed_at: agoMs(1) }, old(process.pid)), "s_one", NOW, 0), false);
  assert.equal(isListening(store(OPEN, old(process.pid, 1)), "s_one", NOW, 0), false);
});

test("a command in the last ten minutes is listening, and a missing, legacy or unreadable session never is", () => {
  const ran = (age: number) => ({ at: agoMs(age) });
  assert.equal(isListening(store(OPEN, null, ran(AGENT_LIVENESS.RECENT_COMMAND_MS)), "s_one", NOW), true);
  assert.equal(isListening(store(OPEN, null, ran(AGENT_LIVENESS.RECENT_COMMAND_MS + 1)), "s_one", NOW), false);
  assert.equal(isListening(store(null, null, ran(0)), "s_one", NOW), false);
  const legacy: SessionRead = { schema: 1, id: "legacy", created_at: null, closed_at: null, synthetic: true };
  assert.equal(isListening(store(legacy, null, ran(0)), "legacy", NOW), false);
  const broken: ListeningStore = {
    ...store(OPEN, null, ran(0)),
    read: () => {
      throw new Error("unreadable");
    }
  };
  assert.equal(isListening(broken, "s_one", NOW), false);
});

test("isListening asks the process test it is given", () => {
  const beat: Heartbeat = { pid: 4242, handoff_rev: 0, at: agoMs(60000) };
  const asked: unknown[] = [];
  const alive = (pid: unknown) => {
    asked.push(pid);
    return true;
  };
  assert.equal(isListening(store(OPEN, beat), "s_one", NOW, 0, alive), true);
  assert.deepEqual(asked, [4242]);
  assert.equal(isListening(store(OPEN, beat), "s_one", NOW, 0, () => false), false);
});
