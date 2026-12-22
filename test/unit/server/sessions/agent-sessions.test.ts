/*
 * read-when: Changing src/server/sessions/agent-sessions.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { AGENT_LIVENESS } from "../../../../src/contract/agent-liveness.ts";
import { createStore, LEGACY_ID, mintId, SCHEMA } from "../../../../src/server/sessions/agent-sessions.ts";
import type { FeedProbe, StoreOptions } from "../../../../src/server/sessions/agent-sessions.ts";
import { handoffRev } from "../../../../src/server/sessions/liveness.ts";
import { createWatchers } from "../../../../src/server/sessions/watchers.ts";

const STATE = AGENT_LIVENESS.STATE;

function setup(t: TestContext, options: Omit<StoreOptions, "dir"> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-agent-sessions-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let ticks = 0;
  const now = () => "time-" + String((ticks += 1));
  const store = createStore({ dir, now, ...options });
  const folder = (id: string) => path.join(dir, "agent-sessions", id);
  const record = (id: string) => fs.readFileSync(path.join(folder(id), "session.json"), "utf8");
  const feed = (id: string) => store.wake.read(id).map((line) => line["kind"]);
  const plant = (id: string, text: string) => {
    fs.mkdirSync(folder(id), { recursive: true });
    fs.writeFileSync(path.join(folder(id), "session.json"), text);
  };
  return { dir, store, folder, record, feed, plant };
}

function written(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

test("a store needs a state folder", () => {
  assert.throws(() => createStore({ dir: "" }), /agent_sessions\.createStore: dir is required/);
});

test("agent sessions are durable, closeable, and reopenable", (t) => {
  const { dir, store } = setup(t);
  const made = store.create();
  assert.match(made.id, /^s_[a-f0-9]{16}$/);
  assert.notEqual(mintId(), mintId());
  assert.equal(store.requireOpen(made.id).closed_at, null);
  assert.equal(store.openSessions().length, 1);
  store.close(made.id);
  assert.throws(() => store.requireOpen(made.id), {
    message: "agent session " + made.id + " is closed; run `lahe session reopen " + made.id + "`"
  });
  assert.equal(store.openSessions().length, 0);
  assert.equal(store.list().length, 1);
  store.reopen(made.id);
  assert.equal(store.requireOpen(made.id).closed_at, null);
  assert.equal(createStore({ dir }).read(made.id)?.id, made.id);
});

test("a new session is written whole, owner-only, with its wake feed already there", (t) => {
  const { store, record, folder } = setup(t);
  const made = store.create({ id: "s_new", name: "  window  ", created_by: "library" });
  const expected = { schema: SCHEMA, id: "s_new", created_at: "time-1", closed_at: null, handoff_rev: 0, created_by: "library", name: "window" };
  assert.deepEqual(made, expected);
  assert.equal(record("s_new"), written(expected));
  assert.equal(fs.statSync(path.join(folder("s_new"), "session.json")).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(path.join(folder("s_new"), "wake.log"), "utf8"), "");
  assert.equal("created_by" in store.create({ id: "s_other", created_by: "someone" }), false);
});

test("the feed is made before the record, and an id that exists is returned as it is, with its feed made if missing", (t) => {
  const { store, folder, record } = setup(t);
  const order: string[] = [];
  const open = fs.openSync;
  const rename = fs.renameSync;
  const opened = t.mock.method(fs, "openSync", (...args: Parameters<typeof fs.openSync>) => {
    order.push(path.basename(String(args[0])));
    return open(...args);
  });
  const renamed = t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    order.push(path.basename(String(to)));
    rename(from, to);
  });
  store.create({ id: "s_one", name: "first" });
  opened.mock.restore();
  renamed.mock.restore();
  assert.deepEqual(order.filter((name) => !name.endsWith(".tmp")), ["wake.log", "session.json"]);
  const before = record("s_one");
  fs.rmSync(path.join(folder("s_one"), "wake.log"));
  assert.equal(store.create({ id: "s_one", name: "second" }).name, "first");
  assert.equal(record("s_one"), before);
  assert.ok(fs.existsSync(path.join(folder("s_one"), "wake.log")));
});

test("legacy is synthetic and cannot be opened or mutated", (t) => {
  const { store } = setup(t);
  assert.deepEqual(store.read(LEGACY_ID), { schema: 1, id: "legacy", created_at: null, closed_at: null, synthetic: true });
  assert.throws(() => store.create({ id: LEGACY_ID }), { message: 'invalid agent session id "legacy"' });
  assert.throws(() => store.create({ id: "../x" }), /invalid agent session id/);
  assert.throws(() => store.read("../x"), { message: 'invalid agent session id "../x"' });
  for (const id of [LEGACY_ID, "s_missing"]) {
    const unknown = { message: 'unknown agent session "' + id + '"' };
    assert.throws(() => store.requireOpen(id), unknown);
    assert.throws(() => store.close(id), unknown);
    assert.throws(() => store.reopen(id), unknown);
    assert.throws(() => store.takeover(id), unknown);
    assert.throws(() => store.setName(id, "x"), unknown);
  }
  assert.equal(store.read("s_missing"), null);
});

test("corrupt session metadata fails loud, and is never repaired", (t) => {
  const { store, plant, record } = setup(t);
  plant("s_broken", "not json");
  assert.throws(() => store.read("s_broken"), /^Error: agent session s_broken has unreadable session\.json: /);
  assert.throws(() => store.create({ id: "s_broken" }), /unreadable session\.json/);
  assert.throws(() => store.takeover("s_broken"), /unreadable session\.json/);
  assert.equal(record("s_broken"), "not json");
  for (const text of ["null", "[]", '{"schema":2,"id":"s_bad"}', '{"schema":1,"id":"s_other"}']) {
    plant("s_bad", text);
    assert.throws(() => store.read("s_bad"), { message: "agent session s_bad has invalid session.json" }, text);
  }
});

test("a record that cannot be read for another reason is named too", (t) => {
  const { store, folder } = setup(t);
  fs.mkdirSync(path.join(folder("s_dir"), "session.json"), { recursive: true });
  assert.throws(() => store.read("s_dir"), /agent session s_dir has unreadable session\.json: /);
});

test("an explicit takeover advances stewardship without moving owned reviews", (t) => {
  const { store, record, feed } = setup(t);
  const made = store.create({ id: "s_handoff" });
  assert.equal(handoffRev(made), 0);
  store.close(made.id);
  const handedOff = store.takeover(made.id);
  assert.equal(handedOff.closed_at, null);
  assert.equal(handedOff.handoff_rev, 1);
  assert.equal(handedOff.taken_over_at, "time-3");
  assert.equal(record("s_handoff"), written(handedOff));
  assert.equal(store.takeover(made.id).handoff_rev, 2);
  assert.equal(store.handoffRev(store.read("s_handoff")), 2);
  assert.equal(store.requireOpen(made.id).id, made.id);
  assert.deepEqual(feed("s_handoff"), ["closed", "takeover", "takeover"]);
});

test("closing twice adds one line, and a reopen keeps the revision and makes a missing feed", (t) => {
  const { store, feed, folder, record } = setup(t);
  store.create({ id: "s_one" });
  store.takeover("s_one");
  assert.equal(store.close("s_one").closed_at, "time-3");
  assert.equal(store.close("s_one").closed_at, "time-3");
  assert.deepEqual(feed("s_one"), ["takeover", "closed"]);
  fs.rmSync(path.join(folder("s_one"), "wake.log"));
  const open = store.reopen("s_one");
  assert.deepEqual([open.closed_at, open.handoff_rev], [null, 1]);
  assert.equal(record("s_one"), written(open));
  assert.ok(fs.existsSync(path.join(folder("s_one"), "wake.log")));
  const before = fs.statSync(path.join(folder("s_one"), "session.json")).ino;
  store.reopen("s_one");
  assert.equal(fs.statSync(path.join(folder("s_one"), "session.json")).ino, before, "an open one is not written");
});

test("a feed that cannot be written does not undo a close or a takeover", (t) => {
  const { store } = setup(t);
  store.create({ id: "s_one" });
  t.mock.method(fs, "appendFileSync", () => {
    throw new Error("disk full");
  });
  assert.equal(store.close("s_one").closed_at, "time-2");
  assert.equal(store.takeover("s_one").handoff_rev, 1);
  assert.equal(store.read("s_one")?.closed_at, null);
});

test("a session is created with a name, renamed, and cleared", (t) => {
  const { store } = setup(t);
  assert.equal(store.create({ id: "s_named", name: "  lahe updates 9/16 " }).name, "lahe updates 9/16");
  store.setName("s_named", "amber banner");
  assert.equal(store.read("s_named")?.name, "amber banner");
  store.setName("s_named", "");
  assert.equal(Object.hasOwn(store.read("s_named") ?? {}, "name"), false, "unset means no field");
  store.setName("s_named", "a");
  store.setName("s_named", null);
  assert.equal(Object.hasOwn(store.read("s_named") ?? {}, "name"), false);
  assert.equal(Object.hasOwn(store.create({ id: "s_plain" }), "name"), false);
});

test("only a page is remembered as where a name came from", (t) => {
  const { store } = setup(t);
  store.create({ id: "s_one" });
  assert.equal(store.setName("s_one", "title", { source: "page" }).name_source, "page");
  assert.equal("name_source" in store.setName("s_one", "typed", { source: "human" }), false);
  store.setName("s_one", "title", { source: "page" });
  assert.equal("name_source" in store.setName("s_one", "", { source: "page" }), false);
});

test("a takeover can carry the new agent's name", (t) => {
  const { store } = setup(t);
  store.create({ id: "s_handed", name: "old window" });
  const taken = store.takeover("s_handed", { name: "new window" });
  assert.deepEqual([taken.name, taken.handoff_rev], ["new window", 1]);
  assert.equal(store.takeover("s_handed").name, "new window", "no name given keeps it");
  assert.equal(store.takeover("s_handed", {}).name, "new window");
  assert.equal("name" in store.takeover("s_handed", { name: "  " }), false);
  store.setName("s_handed", "back", { source: "page" });
  const cleared = store.takeover("s_handed", { name: null });
  assert.equal("name" in cleared || "name_source" in cleared, false);
});

test("fields this build does not know survive every rewrite, in their places", (t) => {
  const { store, plant, record } = setup(t);
  const stored = { future: { a: 1 }, schema: 1, id: "s_old", created_at: "then", name: "n", closed_at: null, later: true };
  plant("s_old", written(stored));
  store.setName("s_old", "m");
  assert.equal(record("s_old"), written({ ...stored, name: "m" }));
  store.close("s_old");
  assert.equal(record("s_old"), written({ ...stored, name: "m", closed_at: "time-1" }));
  store.takeover("s_old");
  assert.equal(record("s_old"), written({ ...stored, name: "m", closed_at: null, handoff_rev: 1, taken_over_at: "time-2" }));
});

test("sessions are listed by id, and a folder with no record is not one", (t) => {
  const { store, folder, dir } = setup(t);
  assert.deepEqual(store.list(), []);
  store.create({ id: "s_b" });
  store.create({ id: "s_a" });
  fs.mkdirSync(folder("s_half"), { recursive: true });
  fs.mkdirSync(folder(LEGACY_ID), { recursive: true });
  fs.writeFileSync(path.join(dir, "agent-sessions", "stray-file"), "");
  fs.mkdirSync(path.join(dir, "agent-sessions", ".hidden"));
  assert.deepEqual(store.list().map((session) => session.id), ["s_a", "s_b"]);
  store.close("s_a");
  assert.deepEqual(store.openSessions().map((session) => session.id), ["s_b"]);
});

test("an unreadable record stops the list, with the session named", (t) => {
  const { store, plant } = setup(t);
  store.create({ id: "s_fine" });
  plant("s_broken", "{");
  assert.throws(() => store.list(), /agent session s_broken has unreadable/);
  assert.throws(() => store.openSessions(), /s_broken/);
});

test("the store reads the heartbeat, the activity stamp and the watcher off the machine", async (t) => {
  const probe = (answer: boolean) => createWatchers({ probe: () => Promise.resolve({ listening: answer, supported: true }) });
  const { dir, store } = setup(t, { watchers: probe(false), now: () => new Date().toISOString() });
  store.create({ id: "s_disk" });
  assert.deepEqual(await store.warmWatching(["s_disk"]), [false]);
  const waiting = { unanswered: 1, oldestUnansweredAt: new Date(Date.now() - 400000).toISOString() };
  assert.equal(store.liveness("s_disk", waiting).state, STATE.NO_AGENT);
  assert.equal(store.watchingFeed("s_disk"), false);
  assert.equal(store.liveness("s_disk", { ...waiting, listening: true }).listening, true, "an answer given is not asked for");
  store.touchActivity("s_disk");
  assert.equal(store.liveness("s_disk", waiting).state, STATE.WORKING, "a command just ran");
  assert.equal(store.liveness("s_disk", { unanswered: 0 }).state, STATE.NONE, "and nothing waiting says nothing");
  assert.equal(store.liveness("s_disk").state, STATE.NONE);
  const armed = createStore({ dir, watchers: probe(true) });
  await armed.warmWatching(["s_disk"]);
  assert.equal(armed.watchingFeed("s_disk"), true);
});

test("a probe that throws, or cannot be asked to wait, is no answer", async (t) => {
  const throwing: FeedProbe = {
    listening: () => {
      throw new Error("no");
    },
    refresh: () => {
      throw new Error("no");
    }
  };
  const { store, dir } = setup(t, { watchers: throwing });
  assert.equal(store.watchingFeed("s_one"), null);
  assert.deepEqual(await store.warmWatching(["s_one", "s_two"]), [null, null]);
  assert.deepEqual(await createStore({ dir, watchers: { listening: () => true } }).warmWatching(["s_one"]), []);
});

test("the answer names the session, never a path, and survives an unreadable record", (t) => {
  const { store, plant } = setup(t, { watchers: { listening: () => null } });
  store.create({ id: "s_one", name: "window" });
  const answer = store.liveness("s_one", { unanswered: 1 });
  assert.deepEqual([answer.session_id, answer.session_name, answer.state_dir_flag_needed], ["s_one", "window", true]);
  plant("s_one", "{");
  const broken = store.liveness("s_one", { unanswered: 1 });
  assert.deepEqual([broken.session_id, broken.session_name], ["s_one", null]);
  const legacy = store.liveness(LEGACY_ID);
  assert.deepEqual([legacy.session_id, legacy.state_dir_flag_needed], [null, false]);
});

function countFileCalls(t: TestContext, work: () => void): number {
  let calls = 0;
  const restore: (() => void)[] = [];
  const names = ["accessSync", "existsSync", "lstatSync", "statSync", "openSync", "readFileSync", "readdirSync", "readSync", "realpathSync", "fstatSync", "writeFileSync", "renameSync", "mkdirSync", "chmodSync", "closeSync"] as const;
  for (const name of names) {
    const real = fs[name];
    const mock = t.mock.method(fs, name, (...args: unknown[]): unknown => {
      calls += 1;
      const result: unknown = Reflect.apply(real, fs, args);
      return result;
    });
    restore.push(() => {
      mock.mock.restore();
    });
  }
  work();
  for (const undo of restore) undo();
  return calls;
}

test("the rail's poll reads the same few files with 10 sessions and with 300", (t) => {
  const { store } = setup(t, { watchers: { listening: () => false } });
  store.create({ id: "s_polled" });
  store.writeMonitor("s_polled", { pid: process.pid });
  store.touchActivity("s_polled");
  const poll = () => store.liveness("s_polled", { unanswered: 1 });
  for (let i = 1; i < 10; i += 1) store.create({ id: "s_" + String(i) });
  const few = countFileCalls(t, poll);
  for (let i = 10; i < 300; i += 1) store.create({ id: "s_" + String(i) });
  const many = countFileCalls(t, poll);
  assert.equal(many, few);
  assert.ok(few > 0 && few <= 15, String(few));
});
