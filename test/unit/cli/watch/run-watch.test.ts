/*
 * read-when: Changing src/cli/watch/run-watch.ts, watch-set.ts or watched-reviews.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { drainCommand } from "../../../../src/contract/agent-commands.ts";
import { MONITOR } from "../../../../src/contract/agent-liveness.ts";
import type { SessionStore } from "../../../../src/server/sessions/agent-sessions.ts";
import type { Heartbeat } from "../../../../src/server/sessions/monitor-files.ts";
import { agentSessionPath, eventsPath, metaPath, monitorPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";
import { watch } from "./rig.ts";

const HOUR = 3600000;
const A = ["--session", "s_a"];
const BOTH = ["--session", "s_a", "--session", "s_b"];
const ONE_ITEM = { items: ["r/c/1"] };
const OTHER_PID = process.pid;
const OWN_PID = 2 ** 22 + 1;

function two(t: TestContext): { readonly dir: string; readonly sessions: SessionStore } {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_a" });
  sessions.create({ id: "s_b" });
  return { dir, sessions };
}

function refusing(t: TestContext, file: string, code: string): () => void {
  const read = fs.readFileSync;
  const mocked = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    if (args[0] === file) throw Object.assign(new Error(code + ": refused"), { code });
    return read(...args);
  });
  return () => {
    mocked.mock.restore();
  };
}

describe("the four ways a monitor ends", () => {
  test("idle polls stay local until work appears, then monitor prints once and exits", async (t) => {
    const { dir } = two(t);
    const ran = await watch(dir, [...A, "--interval", "7"], { look: (looks) => (looks === 3 ? ONE_ITEM : {}) });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.waits, [7000, 7000]);
    assert.equal(ran.out.split("\n").length, 2, "one line");
    assert.equal(ran.err, "");
  });

  test("a closed session exits with SESSION_CLOSED off the real session record", async (t) => {
    const { dir, sessions } = two(t);
    sessions.close("s_a");
    const ran = await watch(dir, A, { look: () => ONE_ITEM });
    assert.equal(ran.code, 5);
    assert.deepEqual([ran.looked, ran.waits], [[], []], "a closed session is never polled");
    assert.equal(ran.err, "lahe monitor: agent session s_a is closed; monitoring has ended; do not relaunch this monitor\n");
  });

  test("a session closed mid-loop exits SESSION_CLOSED rather than polling forever", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, A, { look: () => { sessions.close("s_a"); return {}; } });
    assert.equal(ran.code, 5);
    assert.equal(ran.looked.length, 1);
    assert.match(ran.err, /monitoring has ended/);
  });

  test("takeover fences the old monitor before it can deliver another agent's work", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, A, { look: () => { sessions.takeover("s_a"); return ONE_ITEM; } });
    assert.equal(ran.code, 6);
    assert.equal(ran.out, "", "work captured after takeover is never delivered to the old agent");
    assert.equal(ran.err, "lahe monitor: agent session s_a was taken over; this older monitor has ended; do not relaunch it\n");
    assert.equal(sessions.readHandedOver("s_a"), null);
  });

  test("a wake from before a takeover starts no monitor", async (t) => {
    const { dir, sessions } = two(t);
    sessions.takeover("s_a");
    const ran = await watch(dir, [...A, "--handoff-rev", "0"], { look: () => ONE_ITEM });
    assert.equal(ran.code, 6);
    assert.match(ran.err, /session s_a changed hands before its watcher started; skipping this stale request/);
    assert.equal(sessions.readMonitor("s_a"), null);
  });
});

describe("the heartbeat", () => {
  test("the heartbeat is on disk before the first poll ever finishes", async (t) => {
    const { dir, sessions } = two(t);
    const nowIso = /^\d{4}-\d\d-\d\dT/;
    const beats: (Heartbeat | null)[] = [];
    await watch(dir, A, { pid: 4242, look: () => { beats.push(sessions.readMonitor("s_a")); return ONE_ITEM; } });
    const [beat] = beats;
    assert.match(beat?.at ?? "", nowIso);
    assert.deepEqual({ ...beat, at: "" }, { pid: 4242, handoff_rev: 0, at: "", primary: "s_a" });
  });

  test("a work exit takes the heartbeat down, so the relaunch it just asked for is not refused", async (t) => {
    const { dir } = two(t);
    assert.equal((await watch(dir, A, { look: () => ONE_ITEM })).code, 0);
    assert.equal(fs.existsSync(monitorPath(dir, "s_a")), false, "no heartbeat is left claiming to watch");
    const again = await watch(dir, A, { pid: OWN_PID, look: () => ({ items: ["r/c/2"] }) });
    assert.equal(again.code, 0, again.err);
  });

  test("a closed session exit clears the heartbeat, and a newer monitor's heartbeat is left alone", async (t) => {
    const { dir, sessions } = two(t);
    await watch(dir, A, { pid: 4242, look: () => { sessions.close("s_a"); return {}; } });
    assert.equal(fs.existsSync(monitorPath(dir, "s_a")), false);
    const ran = await watch(dir, ["--session", "s_b"], {
      pid: 4242,
      look: () => {
        sessions.takeover("s_b");
        sessions.writeMonitor("s_b", { pid: 9999, handoff_rev: 1 });
        return {};
      }
    });
    assert.equal(ran.code, 6);
    assert.equal(sessions.readMonitor("s_b")?.pid, 9999);
  });

  test("a heartbeat goes into every watched session, each with its own rev and primary naming the first", async (t) => {
    const { dir, sessions } = two(t);
    sessions.takeover("s_b");
    let seen: unknown = null;
    await watch(dir, BOTH, {
      pid: 777,
      look: (...[, one]) => {
        seen ??= ["s_a", "s_b"].map((id) => ({ ...sessions.readMonitor(id), at: "" }));
        return one.id === "s_b" ? ONE_ITEM : {};
      }
    });
    assert.deepEqual(seen, [
      { pid: 777, handoff_rev: 0, at: "", primary: "s_a" },
      { pid: 777, handoff_rev: 1, at: "", primary: "s_a" }
    ]);
    assert.deepEqual([sessions.readMonitor("s_a"), sessions.readMonitor("s_b")], [null, null]);
  });

  test("a look that takes longer than a heartbeat stays fresh does not let the heartbeat go stale", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { dir, sessions } = two(t);
    const at: (string | undefined)[] = [];
    let nowMs = Date.now();
    const ran = await watch(dir, [...A, "--interval", "3600"], {
      look: () => {
        for (let tick = 0; tick < 3; tick += 1) {
          sessions.clearMonitor("s_a");
          nowMs += MONITOR.INTERVAL_SECONDS * 1000;
          t.mock.timers.tick(MONITOR.INTERVAL_SECONDS * 1000);
          at.push(sessions.readMonitor("s_a")?.at);
        }
        return ONE_ITEM;
      },
      nowMs: () => nowMs
    });
    assert.equal(ran.code, 0);
    assert.equal(at.filter((time) => time !== undefined).length, 3, "written once in each 15 seconds");
  });

  test("idle polls do not stamp the session as active: a monitor is not an agent working", async (t) => {
    const w = world(t);
    w.review("r", "s_a");
    await watch(w.dir, A, { between: (waits) => { if (waits === 2) w.sessions.close("s_a"); } });
    assert.equal(w.sessions.readActivity("s_a"), null);
  });
});

describe("one monitor for a session", () => {
  test("a second monitor refuses to start while a live one holds the same rev", async (t) => {
    const { dir, sessions } = two(t);
    for (const ageMs of [0, 46000, HOUR]) {
      sessions.writeMonitor("s_a", { pid: OTHER_PID, handoff_rev: 0 });
      const ran = await watch(dir, A, { pid: OWN_PID, nowMs: () => Date.now() + ageMs, ranFor: () => 2 * HOUR, look: () => ONE_ITEM });
      assert.equal(ran.code, 4);
      assert.deepEqual(ran.looked, []);
      assert.equal(
        ran.err,
        "lahe monitor: agent session s_a already has a live monitor (pid " + String(OTHER_PID) +
          "). Two monitors deliver the same work twice. Use that one, or stop it first.\n"
      );
      assert.equal(sessions.readMonitor("s_a")?.pid, OTHER_PID, "and its heartbeat stays");
    }
  });

  test("a live monitor on either session refuses a second one", async (t) => {
    const { dir, sessions } = two(t);
    sessions.writeMonitor("s_b", { pid: OTHER_PID, handoff_rev: 0 });
    const ran = await watch(dir, BOTH, { pid: OWN_PID, ranFor: () => HOUR, look: () => ONE_ITEM });
    assert.equal(ran.code, 4);
    assert.match(ran.err, /s_b already has a live monitor/);
    assert.equal(sessions.readMonitor("s_a"), null);
  });

  test("a dead monitor's number that another program has now holds nothing", async (t) => {
    const { dir, sessions } = two(t);
    sessions.writeMonitor("s_a", { pid: OTHER_PID, handoff_rev: 0 });
    const ran = await watch(dir, A, { pid: OWN_PID, nowMs: () => Date.now() + 60000, ranFor: () => 30000, look: () => ONE_ITEM });
    assert.equal(ran.code, 0, ran.err);
  });

  test("of two that start at once one ends, and it hands nothing over", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, A, {
      pid: OWN_PID,
      ranFor: () => HOUR,
      look: () => {
        sessions.writeMonitor("s_a", { pid: OTHER_PID, handoff_rev: 0 });
        return ONE_ITEM;
      }
    });
    assert.equal(ran.code, 4);
    assert.equal(ran.out, "");
    assert.equal(sessions.readMonitor("s_a")?.pid, OTHER_PID);
  });

  test("another monitor that turns up between two looks ends this one, and keeps its heartbeat", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, A, {
      pid: OWN_PID,
      ranFor: () => HOUR,
      look: () => ({}),
      between: () => { sessions.writeMonitor("s_a", { pid: OTHER_PID, handoff_rev: 0 }); }
    });
    assert.deepEqual([ran.code, ran.looked.length], [4, 1]);
    assert.equal(sessions.readMonitor("s_a")?.pid, OTHER_PID);
  });

  test("a Codex watcher beside a live monitor never says that it is ready", async (t) => {
    const { dir, sessions } = two(t);
    sessions.writeMonitor("s_b", { pid: OTHER_PID, handoff_rev: 0 });
    const ran = await watch(dir, BOTH, {
      pid: OWN_PID,
      ranFor: () => HOUR,
      queued: {
        thread: "t", expected: new Map(), more: () => [], handOver: () => Promise.resolve(true),
        onReady: () => assert.fail("it is not ready")
      }
    });
    assert.equal(ran.code, 4);
    assert.equal(sessions.readMonitor("s_a"), null);
  });

  test("a heartbeat that cannot be read just now is waited for, and does not let a second monitor start", async (t) => {
    const { dir, sessions } = two(t);
    sessions.writeMonitor("s_a", { pid: OTHER_PID, handoff_rev: 0 });
    const readable = refusing(t, monitorPath(dir, "s_a"), "EMFILE");
    const ran = await watch(dir, A, { pid: OWN_PID, ranFor: () => HOUR, look: () => ONE_ITEM, between: readable });
    assert.equal(ran.code, 4);
    assert.equal(ran.waits.length, 1);
  });
});

describe("several sessions", () => {
  test("work in either session exits 0, with the drain for that session and a relaunch naming both", async (t) => {
    const { dir } = two(t);
    const ran = await watch(dir, BOTH, { look: (looks, one) => (one.id === "s_b" && looks > 2 ? ONE_ITEM : {}) });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.looked, ["s_a", "s_b", "s_a", "s_b"]);
    assert.equal(ran.out.includes(drainCommand("s_a", dir)), false, "no drain for a session with no work");
    assert.ok(ran.out.includes(drainCommand("s_b", dir)));
    assert.ok(ran.out.includes("lahe monitor --session s_a --session s_b --state-dir " + dir));
  });

  test("when one session closes, the monitor says so, drops it, and keeps watching the other", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, BOTH, {
      look: (looks) => (looks === 4 ? ONE_ITEM : {}),
      between: (waits) => { if (waits === 1) sessions.close("s_a"); }
    });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.looked, ["s_a", "s_b", "s_b", "s_b"]);
    assert.equal(ran.err, "lahe monitor: agent session s_a is closed; no longer watching it; still watching s_b\n");
    assert.ok(ran.out.includes("lahe monitor --session s_b --state-dir " + dir));
    assert.equal(ran.out.includes("--session s_a"), false, "the relaunch leaves the closed session out");
    assert.equal(sessions.readMonitor("s_a"), null, "the dropped session's heartbeat comes down");
  });

  test("a takeover of either session fences it: its work captured in that poll is never delivered", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, BOTH, {
      look: (looks, one) => {
        if (one.id === "s_b") sessions.takeover("s_b");
        return one.id === "s_b" || looks === 3 ? ONE_ITEM : {};
      }
    });
    assert.equal(ran.code, 0);
    assert.match(ran.out, /: 1 item waiting\./, "only s_a's item is counted");
    assert.equal(ran.out.includes(drainCommand("s_b", dir)), false);
    assert.equal(ran.err, "lahe monitor: agent session s_b was taken over; no longer watching it; still watching s_a\n");
  });

  test("the monitor exits with a session's own code only when no session is left", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, BOTH, {
      look: () => ({}),
      between: (waits) => {
        if (waits === 1) sessions.close("s_a");
        else sessions.takeover("s_b");
      }
    });
    assert.equal(ran.code, 6);
    assert.match(ran.err, /s_b was taken over; this older monitor has ended; do not relaunch it/);
  });

  test("a closed session at startup is dropped when another is still open", async (t) => {
    const { dir, sessions } = two(t);
    sessions.close("s_a");
    const ran = await watch(dir, BOTH, { look: () => ONE_ITEM });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.looked, ["s_b"]);
    assert.equal(ran.err, "lahe monitor: agent session s_a is closed; no longer watching it; still watching s_b\n");
  });

  test("an unknown session among several is bad usage, before anything is written", async (t) => {
    const { dir, sessions } = two(t);
    const ran = await watch(dir, ["--session", "s_a", "--session", "s_ghost"], { look: () => ONE_ITEM });
    assert.equal(ran.code, 4);
    assert.equal(ran.err, 'lahe monitor: unknown agent session "s_ghost"\n');
    assert.equal(sessions.readMonitor("s_a"), null);
  });
});

test("the printed drain and relaunch carry --state-dir only when it is not the default", async (t) => {
  const { dir } = two(t);
  const elsewhere = await watch(dir, A, { look: () => ONE_ITEM });
  assert.ok(elsewhere.out.includes("--quiet --state-dir " + dir + "."));
  const before = process.env["LAHE_STATE_DIR"];
  process.env["LAHE_STATE_DIR"] = dir;
  t.after(() => {
    if (before === undefined) delete process.env["LAHE_STATE_DIR"];
    else process.env["LAHE_STATE_DIR"] = before;
  });
  const usual = await watch(dir, A, { look: () => ({ items: ["r/c/2"] }) });
  assert.ok(usual.out.includes("Drain: lahe status --session s_a --json --quiet."));
  assert.doesNotMatch(usual.out, /--state-dir/);
});

test("an agent that was handed work is on record as there, in every session it watches", async (t) => {
  const { dir, sessions } = two(t);
  sessions.takeover("s_b");
  const nowMs = Date.parse("2026-08-18T12:00:00.000Z");
  await watch(dir, BOTH, { nowMs: () => nowMs, look: (...[, one]) => (one.id === "s_a" ? ONE_ITEM : {}) });
  assert.deepEqual(sessions.readHandedOver("s_a"), { at: "2026-08-18T12:00:00.000Z", handoff_rev: 0 });
  assert.deepEqual(sessions.readHandedOver("s_b"), { at: "2026-08-18T12:00:00.000Z", handoff_rev: 1 });
});

describe("what does not end a monitor", () => {
  test("a review whose log cannot be read: said once, and the item in it wakes when it can", async (t) => {
    const w = world(t);
    w.review("r_a", "s_a");
    w.item("r_a", "c1", "please look");
    const readable = refusing(t, eventsPath(w.dir, "r_a"), "EACCES");
    const ran = await watch(w.dir, A, { between: (waits) => { if (waits === 3) readable(); } });
    assert.equal(ran.code, 0);
    assert.equal(ran.waits.length, 3);
    assert.equal(ran.err, "lahe status: review r_a could not be read just now (EACCES: refused), so what waits in it is not listed. Run this again\n");
  });

  test("a review whose meta.json cannot be read is not passed over in silence", async (t) => {
    const w = world(t);
    w.review("r_a", "s_a");
    w.item("r_a", "c1", "please look");
    const readable = refusing(t, metaPath(w.dir, "r_a"), "EACCES");
    const ran = await watch(w.dir, A, { between: (waits) => { if (waits === 3) readable(); } });
    assert.equal(ran.code, 0);
    assert.equal(ran.waits.length, 3);
    assert.equal(ran.err, "lahe status: review r_a could not be read just now (EACCES: refused), so what waits in it is not listed. Run this again\n");
  });

  test("a session's record that cannot be read, before the start and later", async (t) => {
    const { dir } = two(t);
    let readable = refusing(t, agentSessionPath(dir, "s_a"), "EMFILE");
    const ran = await watch(dir, A, {
      look: () => ONE_ITEM,
      between: (waits) => {
        if (waits === 2) readable();
      }
    });
    assert.equal(ran.code, 0);
    assert.equal(ran.err, "lahe monitor: agent session s_a has unreadable session.json: EMFILE: refused. Still watching; this is said once.\n");
    const later = await watch(dir, A, {
      look: (looks) => {
        if (looks === 1) readable = refusing(t, agentSessionPath(dir, "s_a"), "EMFILE");
        return { items: ["r/c/2"] };
      },
      between: (waits) => {
        if (waits === 3) readable();
      }
    });
    assert.equal(later.code, 0);
    assert.equal(later.waits.length, 3, "and nothing is handed over while nobody can say whose the session is");
  });

  test("a look that fails altogether", async (t) => {
    const { dir } = two(t);
    const ran = await watch(dir, A, {
      look: (looks) => {
        if (looks < 4) throw new Error("EMFILE: too many open files");
        return ONE_ITEM;
      }
    });
    assert.equal(ran.code, 0);
    assert.equal(ran.err, "lahe monitor: EMFILE: too many open files. Still watching; this is said once.\n");
  });

  test("a server that is silent for an hour", async (t) => {
    const { dir } = two(t);
    const ran = await watch(dir, A, { look: (looks) => (looks < 200 ? { silent: "the helper did not answer." } : ONE_ITEM) });
    assert.equal(ran.code, 0);
    assert.equal(ran.err, "lahe monitor: the helper did not answer. Still watching; this is said once.\n");
  });
});
