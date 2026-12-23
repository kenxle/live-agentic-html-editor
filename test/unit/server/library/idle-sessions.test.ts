/*
 * read-when: Changing src/server/library/idle-sessions.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { CATALOG } from "../../../../src/contract/library.ts";
import { createCatalogActions } from "../../../../src/server/library/actions.ts";
import { createIdleSessions, SESSIONS_A_TURN } from "../../../../src/server/library/idle-sessions.ts";
import type { IdleSessionsOptions } from "../../../../src/server/library/idle-sessions.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { readOnly } from "../../../../src/server/library/sites.ts";
import { createCatalogStore } from "../../../../src/server/library/store.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { hold, release } from "../../../../src/server/store/review-files.ts";
import { createReviews } from "../../../../src/server/store/reviews.ts";
import { activityPath, metaPath, monitorPath, stopWhenQuietPath } from "../../../../src/server/store/state-dir.ts";

const T0 = Date.parse("2026-09-29T16:00:00.000Z");
const MINUTE = 60 * 1000;
const LIMIT = CATALOG.LIBRARY_SESSION_IDLE_MS;

function tempDir(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-idle-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function world(t: TestContext) {
  const dir = tempDir(t);
  const clock = { at: T0 };
  const store = createStore({ dir, now: () => new Date(clock.at).toISOString() });
  const lines: string[] = [];
  const reviews = createReviews({ dir, log: createEventLog({ dir }) });
  const actions = createCatalogActions({
    dir,
    reader: { list: () => Promise.resolve({ attached: null, notice: null, sessions: [] }), describeReview: () => null },
    queue: createQueue({ dir }),
    store: createCatalogStore({ dir }),
    sessions: store,
    pages: readOnly(dir),
    log: (line) => lines.push(line),
    pidAlive: () => true
  });
  const library = (id: string) => store.create({ id, created_by: CATALOG.CREATED_BY_LIBRARY });
  const sweep = (at: number) => actions.sweepLibrarySessions(at);
  const sweeper = (over: Partial<IdleSessionsOptions> = {}) =>
    createIdleSessions({
      dir,
      sessions: store,
      owners: () => new Set(),
      log: (line) => lines.push(line),
      pidAlive: () => true,
      ...over
    });
  const beat = (id: string, ms: number, rev = 0) => store.writeMonitor(id, { pid: process.pid, handoff_rev: rev, at: new Date(ms).toISOString() });
  return { dir, clock, store, reviews, lines, library, sweep, sweeper, beat };
}

test("a quiet Library-started session with no reviews closes at exactly the limit", async (t) => {
  const w = world(t);
  w.library("s_lib");
  assert.deepEqual((await w.sweep(T0 + LIMIT)).closed, ["s_lib"]);
  assert.ok(w.store.read("s_lib")?.closed_at);
  assert.deepEqual(w.lines, ["Library sweep closed session s_lib: started by lahe library, no reviews, quiet"]);
});

test("one millisecond under the limit it is left open", async (t) => {
  const w = world(t);
  w.library("s_lib");
  const out = await w.sweep(T0 + LIMIT - 1);
  assert.deepEqual([out.closed, out.kept], [[], ["s_lib"]]);
  assert.equal(w.store.read("s_lib")?.closed_at, null);
});

test("a lahe command in the window counts from the command, not from the start", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.clock.at = T0 + 20 * MINUTE;
  w.store.touchActivity("s_lib");
  assert.deepEqual((await w.sweep(T0 + LIMIT)).closed, []);
  assert.deepEqual((await w.sweep(T0 + 20 * MINUTE + LIMIT)).closed, ["s_lib"]);
});

test("a live monitor heartbeat keeps it open, however old it is", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.beat("s_lib", T0 + LIMIT);
  assert.deepEqual((await w.sweep(T0 + LIMIT)).closed, []);
  w.beat("s_lib", T0 + LIMIT + MINUTE - 46000);
  assert.deepEqual((await w.sweep(T0 + LIMIT + MINUTE)).closed, []);
});

test("once it owns a review it is left alone, though the review was made between two sweeps", async (t) => {
  const w = world(t);
  w.library("s_lib");
  assert.deepEqual((await w.sweep(T0 + LIMIT - 1)).closed, []);
  w.reviews.create({ id: "r_doc", agent_session_id: "s_lib" });
  assert.deepEqual((await w.sweep(T0 + 2 * LIMIT)).closed, []);
});

test("a taken-over session is left alone, and a takeover between sweeps is seen", async (t) => {
  const w = world(t);
  w.library("s_lib");
  assert.deepEqual((await w.sweep(T0 + LIMIT - 1)).closed, []);
  w.store.takeover("s_lib");
  assert.deepEqual((await w.sweep(T0 + 2 * LIMIT)).closed, []);
});

test("a taken-over session is not ours, even as the only look", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.store.takeover("s_lib");
  const out = await w.sweeper({ sessions: { read: (id) => w.store.read(id), close: () => assert.fail("closed") } }).sweep(T0 + 2 * LIMIT);
  assert.deepEqual([out.closed, out.kept], [[], []]);
});

test("a takeover between the two looks is seen before closing", async (t) => {
  const w = world(t);
  w.library("s_lib");
  const sweeper = w.sweeper({
    owners: () => {
      w.store.takeover("s_lib");
      return new Set();
    }
  });
  assert.deepEqual((await sweeper.sweep(T0 + 2 * LIMIT)).closed, []);
  assert.equal(w.store.read("s_lib")?.closed_at, null);
});

test("a session nobody marked is never closed", async (t) => {
  const w = world(t);
  w.store.create({ id: "s_plain" });
  assert.deepEqual((await w.sweep(T0 + 2 * LIMIT)).closed, []);
});

test("a heartbeat, a command or an owner that cannot be told closes nothing", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.beat("s_lib", T0);
  fs.writeFileSync(activityPath(w.dir, "s_lib"), JSON.stringify({ at: new Date(T0).toISOString() }));
  for (const unreadable of [monitorPath(w.dir, "s_lib"), activityPath(w.dir, "s_lib")]) {
    const sweeper = w.sweeper({
      pidAlive: () => false,
      readFile: (file, encoding) => {
        if (file === unreadable) throw Object.assign(new Error("EMFILE: full"), { code: "EMFILE" });
        return fs.readFileSync(file, encoding);
      }
    });
    const out = await sweeper.sweep(T0 + 2 * LIMIT);
    assert.deepEqual([out.closed, out.kept], [[], ["s_lib"]], unreadable);
  }
  const nobody = w.sweeper({ pidAlive: () => false, owners: () => null });
  const out = await nobody.sweep(T0 + 2 * LIMIT);
  assert.deepEqual([out.closed, out.kept], [[], ["s_lib"]]);
});

test("a meta.json that never reads stops all closing, with one line naming the review until it reads again", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.store.create({ id: "s_other" });
  w.reviews.create({ id: "r_secret", agent_session_id: "s_other", target_path: path.join(w.dir, "private-title.html") });
  const meta = metaPath(w.dir, "r_secret");
  const real = fs.readFileSync;
  let broken = true;
  t.mock.method(fs, "readFileSync", (file: string, encoding: "utf8") => {
    if (broken && file === meta) throw Object.assign(new Error("EACCES: never"), { code: "EACCES" });
    return real(file, encoding);
  });
  hold(w.dir);
  t.after(() => {
    release(w.dir);
  });
  for (let tick = 1; tick <= 3; tick += 1) assert.deepEqual((await w.sweep(T0 + 2 * LIMIT + tick)).closed, []);
  assert.deepEqual(w.lines, [
    "Library sweep closes no session while the meta.json of review r_secret cannot be read: nobody knows whose review it is"
  ]);
  broken = false;
  assert.deepEqual((await w.sweep(T0 + 2 * LIMIT + 4)).closed, ["s_lib"]);
});

test("a second sweep with nothing changed reads no session or review file", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.library("s_listening");
  w.reviews.create({ id: "r_doc", agent_session_id: "s_lib" });
  w.beat("s_listening", T0 + 2 * LIMIT);
  const real = fs.readFileSync;
  const reads: string[] = [];
  t.mock.method(fs, "readFileSync", (file: string, encoding: "utf8") => {
    reads.push(file);
    return real(file, encoding);
  });
  const about = () => reads.filter((file) => file.endsWith("session.json") || file.endsWith("meta.json"));
  await w.sweep(T0 + 2 * LIMIT);
  assert.ok(about().some((file) => file.endsWith("session.json")));
  assert.ok(about().some((file) => file.endsWith("meta.json")));
  reads.length = 0;
  await w.sweep(T0 + 2 * LIMIT);
  assert.deepEqual(about(), []);
});

test("a session that is not the Library's is looked at once in the server's life", async (t) => {
  const w = world(t);
  for (let i = 0; i < 640; i += 1) w.store.create({ id: "s_" + String(i) });
  const sweeper = w.sweeper();
  await sweeper.sweep(T0);
  let calls = 0;
  for (const name of ["statSync", "lstatSync", "readFileSync", "readdirSync", "openSync"] as const) {
    const real = fs[name];
    t.mock.method(fs, name, (...args: unknown[]): unknown => {
      calls += 1;
      return Reflect.apply(real, fs, args);
    });
  }
  const settled = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(w.dir, "agent-sessions"), settled, settled);
  await sweeper.sweep(T0);
  calls = 0;
  await sweeper.sweep(T0);
  assert.equal(calls, 1);
});

test("closing the last open session asks the server to stop once quiet", async (t) => {
  const w = world(t);
  w.library("s_lib");
  await w.sweeper().sweep(T0 + LIMIT);
  const asked: unknown = JSON.parse(fs.readFileSync(stopWhenQuietPath(w.dir), "utf8"));
  assert.deepEqual(asked, {
    asked_at: new Date(T0 + LIMIT).toISOString(),
    why: "the Library closed the last open agent session, which was quiet"
  });
});

test("with another session still open, or a server that always runs, it asks nothing", async (t) => {
  const w = world(t);
  w.library("s_lib");
  w.store.create({ id: "s_open" });
  await w.sweeper().sweep(T0 + LIMIT);
  assert.equal(fs.existsSync(stopWhenQuietPath(w.dir)), false);
  const other = world(t);
  other.library("s_lib");
  await other.sweeper({ alwaysOn: true }).sweep(T0 + LIMIT);
  assert.equal(fs.existsSync(stopWhenQuietPath(other.dir)), false);
});

test("a close that fails is one line for each reason, and is tried again", async (t) => {
  const w = world(t);
  w.library("s_lib");
  let why = "EROFS: read only";
  let tries = 0;
  const sweeper = w.sweeper({
    sessions: {
      read: (id) => w.store.read(id),
      close: () => {
        tries += 1;
        throw new Error(why);
      }
    }
  });
  for (let tick = 0; tick < 3; tick += 1) assert.deepEqual((await sweeper.sweep(T0 + LIMIT)).kept, ["s_lib"]);
  why = "ENOSPC: full";
  await sweeper.sweep(T0 + LIMIT);
  assert.equal(tries, 4);
  assert.deepEqual(w.lines, [
    "Library sweep could not close idle Library session s_lib: EROFS: read only",
    "Library sweep could not close idle Library session s_lib: ENOSPC: full"
  ]);
});

test("a review made while the sweep gives the server a turn keeps its session open", async (t) => {
  const w = world(t);
  hold(w.dir);
  t.after(() => {
    release(w.dir);
  });
  w.library("s_a");
  for (let i = 0; i < 2 * SESSIONS_A_TURN; i += 1) w.store.create({ id: "s_m" + String(i).padStart(3, "0") });
  w.library("s_z");
  const sweeping = w.sweep(T0 + LIMIT);
  w.reviews.create({ id: "r_late", agent_session_id: "s_z" });
  assert.deepEqual((await sweeping).closed, ["s_a"]);
  assert.equal(w.store.read("s_z")?.closed_at, null);
});
