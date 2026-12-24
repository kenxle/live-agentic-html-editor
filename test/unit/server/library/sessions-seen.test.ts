/*
 * read-when: Changing src/server/library/sessions-seen.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { CLOSED_A_LOOK, createSessionsSeen } from "../../../../src/server/library/sessions-seen.ts";
import type { AgentOnSession, SessionsSeen } from "../../../../src/server/library/sessions-seen.ts";

const MINUTE = 60 * 1000;
const PID = 4242;

interface World {
  readonly dir: string;
  readonly now: number;
  folder(id: string): string;
  put(id: string, name: string, value: unknown): void;
  session(id: string, fields?: object): void;
  beat(id: string, fields?: object): void;
  command(id: string, agoMs: number): void;
  seen(alive?: boolean): SessionsSeen;
  age(id: string): void;
}

function world(t: TestContext): World {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-seen-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const now = Date.now();
  const iso = (agoMs: number): string => new Date(now - agoMs).toISOString();
  const folder = (id: string): string => path.join(dir, "agent-sessions", id);
  const put = (id: string, name: string, value: unknown): void => {
    fs.mkdirSync(folder(id), { recursive: true });
    const file = path.join(folder(id), name);
    fs.writeFileSync(file + ".new", typeof value === "string" ? value : JSON.stringify(value));
    fs.renameSync(file + ".new", file);
  };
  return {
    dir,
    now,
    folder,
    put,
    session: (id, fields = {}) => {
      put(id, "session.json", { schema: 1, id, created_at: iso(MINUTE), ...fields });
    },
    beat: (id, fields = {}) => {
      put(id, "monitor.json", { pid: PID, handoff_rev: 0, at: iso(MINUTE), ...fields });
    },
    command: (id, agoMs) => {
      put(id, "activity.json", { at: iso(agoMs) });
    },
    seen: (alive = true) => createSessionsSeen({ dir, pidAlive: (pid) => alive && pid === PID }),
    age: (id) => {
      const old = new Date(now - 10 * MINUTE);
      fs.utimesSync(folder(id), old, old);
    }
  };
}

function numbered(...[, i]: [unknown, number]): string {
  return "s" + String(i);
}

function said(agent: AgentOnSession): string {
  return agent.state === "watching" ? agent.agent.state + " " + agent.agent.session : agent.state === "away" ? "away " + agent.agent.session : "none";
}

test("a live monitor listens however old its heartbeat, a recent command works, else away, else nothing", (t) => {
  const w = world(t);
  for (const id of ["s_live", "s_dead", "s_worked", "s_left", "s_never"]) w.session(id);
  w.beat("s_live", { at: new Date(w.now - 2 * MINUTE).toISOString() });
  w.beat("s_dead", { pid: 1 });
  w.command("s_worked", 10 * MINUTE);
  w.command("s_left", 10 * MINUTE + 1);
  const seen = w.seen();
  const got = ["s_live", "s_dead", "s_worked", "s_left", "s_never"].map((id) => said(seen.agentOn(id, w.now)));
  assert.deepEqual(got, ["listening s_live", "away s_dead", "working s_worked", "away s_left", "none"]);
  assert.equal(said(seen.agentOn("legacy", w.now)), "none");
});

test("an agent that was just handed work is working for ten minutes, without a monitor or a command", (t) => {
  const w = world(t);
  const given = (id: string, agoMs: number, rev = 0): void => {
    w.session(id);
    w.put(id, "handed-over.json", { at: new Date(w.now - agoMs).toISOString(), handoff_rev: rev });
  };
  given("s_woken", 9 * MINUTE);
  given("s_long_ago", 11 * MINUTE);
  given("s_moved", MINUTE, 1);
  const seen = w.seen();
  assert.deepEqual(["s_woken", "s_long_ago", "s_moved"].map((id) => said(seen.agentOn(id, w.now))), ["working s_woken", "none", "none"]);
  const woken = seen.agentOn("s_woken", w.now);
  assert.equal(woken.state === "watching" ? woken.agent.last_active : null, new Date(w.now - 9 * MINUTE).toISOString());
});

test("a heartbeat from before the computer started is nobody's", (t) => {
  const w = world(t);
  w.session("s1");
  w.beat("s1", { at: new Date(w.now - os.uptime() * 1000 - MINUTE).toISOString() });
  assert.equal(said(w.seen().agentOn("s1", w.now)), "away s1");
});

test("the agent is the heartbeat's primary, when that is a safe id", (t) => {
  const w = world(t);
  w.session("s1");
  w.session("s2", { name: "the other" });
  w.beat("s1", { primary: "s2" });
  const seen = w.seen();
  const got = seen.agentOn("s1", w.now);
  assert.equal(said(got), "listening s2");
  assert.equal(got.state === "watching" ? got.agent.name : null, "the other");
  w.beat("s1", { primary: "../x" });
  assert.equal(said(w.seen().agentOn("s1", w.now)), "listening s1");
});

test("a session that is away is watched from its primary's own session, for this hand-over only", (t) => {
  const w = world(t);
  w.session("s1", { handoff_rev: 2 });
  w.session("s2");
  w.beat("s1", { pid: 1, handoff_rev: 2, primary: "s2" });
  w.command("s2", MINUTE);
  assert.equal(said(w.seen().agentOn("s1", w.now)), "working s2");
  w.beat("s1", { pid: 1, handoff_rev: 1, primary: "s2" });
  assert.equal(said(w.seen().agentOn("s1", w.now)), "away s2", "an older hand-over's heartbeat speaks for nobody");
  w.command("s1", MINUTE * 30);
  w.beat("s1", { pid: 1, handoff_rev: 2, primary: "s2", at: new Date(w.now - 40 * MINUTE).toISOString() });
  w.command("s2", 20 * MINUTE);
  const got = w.seen().agentOn("s1", w.now);
  assert.equal(said(got), "away s2");
  assert.equal(got.state === "away" ? got.agent.last_active : null, new Date(w.now - 20 * MINUTE).toISOString());
});

test("a record says what a session is: named, closed, another's copy, damaged, or not there", (t) => {
  const w = world(t);
  w.session("s1", { name: "mine", name_source: "page", closed_at: "2026-10-01T00:00:00.000Z" });
  w.session("s2");
  w.put("s2", "session.json", { schema: 1, id: "s1" });
  w.put("s3", "session.json", "{");
  w.command("s4", MINUTE);
  const seen = w.seen();
  assert.deepEqual(seen.factsOf("s1"), { state: "ok", closed: true, name: "mine", nameFromPage: true });
  assert.equal(seen.factsOf("s2").state, "bad");
  assert.equal(seen.factsOf("s3").state, "bad");
  assert.equal(seen.factsOf("s4").state, "missing");
  assert.equal(seen.factsOf("legacy").state, "ok");
  assert.equal(seen.factsOf("../x").state, "bad");
  assert.deepEqual(seen.ids(), ["s1", "s2", "s3", "s4"]);
});

test("a linked session file reads as damaged", (t) => {
  const w = world(t);
  w.session("s1");
  w.put("s2", "activity.json", {});
  fs.symlinkSync(path.join(w.folder("s1"), "session.json"), path.join(w.folder("s2"), "session.json"));
  assert.equal(w.seen().factsOf("s2").state, "bad");
});

test("what cannot be read just now stays as it was, and is read again", (t) => {
  const w = world(t);
  w.session("s1", { name: "mine" });
  w.beat("s1");
  w.age("s1");
  const seen = w.seen();
  assert.equal(said(seen.agentOn("s1", w.now)), "listening s1");
  w.beat("s1", { pid: 1 });
  const refused = t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  seen.look(["s1"]);
  assert.equal(seen.factsOf("s1").name, "mine");
  assert.equal(said(seen.agentOn("s1", w.now)), "listening s1");
  refused.mock.restore();
  seen.look(["s1"]);
  assert.equal(said(seen.agentOn("s1", w.now)), "away s1");
  assert.deepEqual(seen.sessionAt("s1", w.now).closed, false);
});

test("a session never read is not known, and a folder that cannot be listed keeps what was listed", (t) => {
  const w = world(t);
  w.session("s1");
  const seen = w.seen();
  const refused = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.equal(seen.ids(), null);
  assert.equal(seen.failed(), true);
  refused.mock.restore();
  assert.deepEqual(seen.ids(), ["s1"]);
  const again = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.deepEqual(seen.ids(), ["s1"]);
  assert.equal(seen.failed(), true);
  again.mock.restore();
  const unread = t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.deepEqual({ ...seen.sessionAt("s1", w.now), key: "" }, {
    id: "s1",
    closed: true,
    name: null,
    started_at: null,
    watching: null,
    unknown: true,
    key: "",
    settled: false
  });
  unread.mock.restore();
});

test("a session's folder is one stat while it does not move, and closed ones are looked at in turn", (t) => {
  const w = world(t);
  const ids = Array.from({ length: CLOSED_A_LOOK + 50 }, numbered);
  for (const id of ids) {
    w.session(id, { closed_at: "2026-10-01T00:00:00.000Z" });
    w.age(id);
  }
  w.session("s_open");
  w.age("s_open");
  const seen = w.seen();
  seen.look([...ids, "s_open"]);
  const stats = t.mock.method(fs, "lstatSync");
  const reads = t.mock.method(fs, "readFileSync");
  seen.look([...ids, "s_open"]);
  assert.equal(reads.mock.callCount(), 0);
  const folders = stats.mock.calls.filter((call) => call.arguments[0].toString().startsWith(path.join(w.dir, "agent-sessions") + path.sep));
  assert.equal(new Set(folders.map((call) => path.relative(path.join(w.dir, "agent-sessions"), call.arguments[0].toString()).split(path.sep)[0])).size, CLOSED_A_LOOK + 1);
});

test("a session's answer for the menu bar says when it can change", (t) => {
  const w = world(t);
  w.session("s1", { name: "mine", created_at: "2026-10-01T00:00:00.000Z" });
  w.age("s1");
  const seen = w.seen();
  const quiet = seen.sessionAt("s1", w.now);
  assert.deepEqual([quiet.closed, quiet.name, quiet.started_at, quiet.watching, quiet.settled], [false, "mine", "2026-10-01T00:00:00.000Z", null, true]);
  assert.equal(quiet.key, seen.keyOf("s1"));
  w.command("s1", MINUTE);
  assert.notEqual(seen.keyOf("s1"), quiet.key);
  const busy = seen.sessionAt("s1", w.now);
  assert.equal(busy.watching?.state, "working");
  assert.equal(busy.settled, false);
});

test("a session folder swapped for a link after the first look is not read through", (t) => {
  const w = world(t);
  w.session("s1", { name: "inside" });
  w.session("s2", { name: "outside" });
  const seen = w.seen();
  assert.equal(seen.factsOf("s1").name, "inside");
  fs.renameSync(w.folder("s1"), w.folder("s1") + "-away");
  fs.symlinkSync(w.folder("s2"), w.folder("s1"));
  seen.look(["s1"]);
  assert.deepEqual([seen.factsOf("s1").state, seen.factsOf("s1").name], ["bad", null]);
});
