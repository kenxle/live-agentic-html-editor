/*
 * read-when: Changing src/server/system/self-stop.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { REASON, createSelfStop } from "../../../../src/server/system/self-stop.ts";
import type { SelfStop, SelfStopOptions, StopReason } from "../../../../src/server/system/self-stop.ts";

const GRACE = 1000;
const OWNER = { pid: process.pid, started_at: "2026-10-07T12:00:00.000Z" };

interface World {
  at: number;
  sessions: unknown[];
  windows: string[];
  seenAt: number | null;
  readonly stops: StopReason[];
  readonly logged: string[];
  sessionReads: number;
}

interface Rig {
  readonly root: string;
  readonly dir: string;
  readonly world: World;
  readonly instance: SelfStop;
  readonly ask: (at?: number) => void;
}

function tempState(t: TestContext): { root: string; dir: string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-self-stop-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, "state");
  fs.mkdirSync(dir);
  return { root, dir };
}

function askIn(dir: string, at: number): void {
  fs.writeFileSync(path.join(dir, "stop-when-quiet.json"), JSON.stringify({ asked_at: new Date(at).toISOString() }));
}

function rig(t: TestContext, more: Partial<SelfStopOptions> = {}, state = tempState(t)): Rig {
  const world: World = { at: 1_000_000, sessions: [], windows: [], seenAt: null, stops: [], logged: [], sessionReads: 0 };
  const instance = createSelfStop({
    dir: state.dir,
    agentSessions: {
      openSessions: () => {
        world.sessionReads += 1;
        return world.sessions;
      }
    },
    reviews: { openWindowReviews: () => world.windows },
    catalog: { seenAt: () => (world.seenAt === null ? null : new Date(world.seenAt).toISOString()) },
    now: () => world.at,
    graceMs: GRACE,
    sweepMs: GRACE,
    owner: OWNER,
    onStop: (reason) => {
      world.stops.push(reason);
    },
    log: {
      serverLog: (line) => {
        world.logged.push(line);
      }
    },
    ...more
  });
  const ask = (at = world.at): void => {
    askIn(state.dir, at);
  };
  return { ...state, world, instance, ask };
}

const stopFile = (r: Rig): string => path.join(r.dir, "stop-when-quiet.json");
const tokenFile = (r: Rig): string => path.join(r.dir, "state-id");
const serviceFile = (r: Rig): string => path.join(r.dir, "service.json");

test("without a stop-when-quiet ask, a quiet server keeps running", (t) => {
  const r = rig(t);
  r.world.at += 100 * GRACE;
  assert.equal(r.instance.check(), null);
  assert.deepEqual(r.world.stops, []);
});

test("after a deferred close the server stops once quiet for the whole grace, not before, and only once", (t) => {
  const r = rig(t);
  r.ask();
  r.world.at += GRACE - 1;
  assert.equal(r.instance.check(), null);
  r.world.at += 1;
  assert.equal(r.instance.check(), REASON.QUIET);
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
  assert.equal(fs.existsSync(stopFile(r)), false);
  assert.deepEqual(r.world.logged, [
    "stopping: no open agent session, no open review window and no Library poll for 1 seconds since the last session close left this helper running"
  ]);
  r.ask();
  r.world.at += 10 * GRACE;
  assert.equal(r.instance.check(), null);
  assert.equal(r.world.stops.length, 1);
});

test("an open review window holds the server, and the grace counts from when it was last seen", (t) => {
  const r = rig(t);
  r.ask();
  r.world.windows = ["r_open"];
  r.world.at += 10 * GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  const lastSeen = r.world.at;
  r.world.windows = [];
  r.world.at = lastSeen + GRACE - 1;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  r.world.at = lastSeen + GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
});

test("a recent Library poll holds the server until the grace runs out after it", (t) => {
  const r = rig(t);
  r.ask();
  r.world.at += 3 * GRACE;
  r.world.seenAt = r.world.at - 10;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  r.world.at = r.world.seenAt + GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
});

test("sessions are looked at only when the two minutes are up, and an open one takes the ask back", (t) => {
  const r = rig(t);
  r.ask();
  r.world.sessions = [{ id: "s_open" }];
  r.world.windows = ["r_open"];
  r.instance.check();
  r.world.windows = [];
  r.world.at += GRACE - 1;
  r.instance.check();
  assert.equal(r.world.sessionReads, 0);
  r.world.at += 1;
  r.instance.check();
  assert.equal(r.world.sessionReads, 1);
  assert.deepEqual(r.world.stops, []);
  assert.equal(fs.existsSync(stopFile(r)), false);
  r.world.sessions = [];
  r.world.at += 100 * GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
});

test("a session that opens and closes inside the two minutes does not cancel the stop", (t) => {
  const r = rig(t);
  r.ask();
  r.world.sessions = [{ id: "s_brief" }];
  r.world.at += GRACE / 2;
  r.instance.check();
  r.world.sessions = [];
  r.world.at += GRACE / 2;
  r.instance.check();
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
});

test("a session list that throws means do not stop, and a log that cannot be written does not keep it up", (t) => {
  let broken = true;
  const stops: StopReason[] = [];
  const r = rig(t, {
    agentSessions: {
      openSessions: () => {
        if (broken) throw new Error("unreadable");
        return [];
      }
    },
    log: {
      serverLog: () => {
        throw new Error("disk full");
      }
    },
    onStop: (reason) => {
      stops.push(reason);
    }
  });
  r.ask();
  r.world.at += 2 * GRACE;
  assert.equal(r.instance.check(), null);
  assert.equal(fs.existsSync(stopFile(r)), true);
  broken = false;
  assert.equal(r.instance.check(), REASON.QUIET);
  assert.deepEqual(stops, [REASON.QUIET]);
});

test("an ask that cannot be parsed counts from now, and one that cannot be read is no ask", (t) => {
  for (const content of ["not json", "{}", '{"asked_at":"nonsense"}', "null"]) {
    const r = rig(t);
    fs.writeFileSync(stopFile(r), content);
    r.world.at += 100 * GRACE;
    assert.equal(r.instance.check(), null, content);
  }
  const r = rig(t);
  fs.mkdirSync(stopFile(r));
  r.world.at += 100 * GRACE;
  r.instance.check();
  assert.equal(r.world.sessionReads, 0);
});

test("a stop request left by an earlier server does not stop a new one", (t) => {
  const state = tempState(t);
  askIn(state.dir, 0);
  const r = rig(t, {}, state);
  assert.equal(fs.existsSync(stopFile(r)), false);
  r.world.at += 100 * GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
});

test("a wake from sleep restarts the grace, so an open page gets its first heartbeat in", (t) => {
  const r = rig(t);
  r.ask();
  r.world.windows = ["r_open"];
  r.instance.check();
  r.world.windows = [];
  r.world.at += 30 * 60 * 1000;
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  r.world.at += GRACE;
  r.instance.check();
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
});

test("an always-on server does not stop for being quiet, even after a deferred close asked it to", (t) => {
  const r = rig(t, { alwaysOn: true });
  r.ask();
  r.world.at += 100 * GRACE;
  assert.equal(r.instance.check(), null);
  assert.equal(r.world.sessionReads, 0);
});

test("a removed state folder stops the server on the second check that misses it, always on or with a session open", (t) => {
  for (const alwaysOn of [false, true]) {
    const r = rig(t, { alwaysOn });
    r.world.sessions = [{ id: "s_open" }];
    r.instance.check();
    fs.rmSync(r.root, { recursive: true, force: true });
    assert.equal(r.instance.check(), null, "one miss is not enough");
    assert.equal(r.instance.check(), REASON.STATE_DIR_GONE);
  }
});

test("one missing check followed by the token back is not a gone state folder", (t) => {
  const r = rig(t);
  const aside = tokenFile(r) + ".aside";
  fs.renameSync(tokenFile(r), aside);
  r.instance.check();
  fs.renameSync(aside, tokenFile(r));
  r.instance.check();
  fs.renameSync(tokenFile(r), aside);
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
});

test("a folder removed and made again, or emptied, is not the server's any more", (t) => {
  for (const remake of [true, false]) {
    const r = rig(t);
    if (remake) {
      fs.rmSync(r.dir, { recursive: true, force: true });
      fs.mkdirSync(r.dir);
    } else {
      for (const name of fs.readdirSync(r.dir)) fs.rmSync(path.join(r.dir, name), { recursive: true, force: true });
    }
    r.instance.check();
    r.instance.check();
    assert.deepEqual(r.world.stops, [REASON.STATE_DIR_GONE]);
  }
});

test("another token stops it, unless service.json still names this process by pid and start time", (t) => {
  const r = rig(t);
  fs.writeFileSync(serviceFile(r), JSON.stringify({ ...OWNER, port: 1 }));
  fs.writeFileSync(tokenFile(r), "the-copy's-token\n");
  r.instance.check();
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  fs.writeFileSync(serviceFile(r), JSON.stringify({ pid: OWNER.pid, started_at: "2026-10-07T13:00:00.000Z" }));
  r.instance.check();
  assert.deepEqual(r.world.stops, [], "the copy's token was adopted");
  fs.writeFileSync(tokenFile(r), "a-third-token\n");
  r.instance.check();
  assert.deepEqual(r.world.stops, [REASON.STATE_DIR_GONE]);
});

test("a token or service.json that cannot be read is never evidence", (t) => {
  const r = rig(t);
  const token = fs.readFileSync(tokenFile(r), "utf8");
  fs.rmSync(tokenFile(r));
  fs.mkdirSync(tokenFile(r));
  r.instance.check();
  r.instance.check();
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  fs.rmdirSync(tokenFile(r));
  fs.writeFileSync(tokenFile(r), "another\n");
  fs.mkdirSync(serviceFile(r));
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
  fs.writeFileSync(tokenFile(r), token);
  r.instance.check();
  assert.deepEqual(r.world.stops, []);
});

test("start checks on the interval, once, and a check that throws is logged and the next one runs", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let calls = 0;
  const r = rig(t, {
    sweepMs: 50,
    graceMs: 100,
    reviews: {
      openWindowReviews: () => {
        calls += 1;
        if (calls === 1) throw new Error("boom");
        return [];
      }
    }
  });
  r.ask();
  r.instance.start();
  r.instance.start();
  t.mock.timers.tick(49);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
  assert.deepEqual(r.world.logged, ["self-stop check failed: boom"]);
  r.world.at += 100;
  t.mock.timers.tick(50);
  assert.equal(calls, 2);
  assert.deepEqual(r.world.stops, [REASON.QUIET]);
  t.mock.timers.tick(500);
  assert.equal(calls, 2);
});

test("stop ends the checks", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const r = rig(t);
  r.ask();
  r.instance.start();
  r.instance.stop();
  r.world.at += 100 * GRACE;
  t.mock.timers.tick(10 * GRACE);
  assert.deepEqual(r.world.stops, []);
});
