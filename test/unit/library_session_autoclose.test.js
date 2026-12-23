// read-when: Changing how a session started by bare `lahe library` closes itself when idle, or when its tests fail.

"use strict";

// A session bare `lahe library` started closes itself when idle (Ken's
// decision, adversary fixes).
//
// Bare `lahe library` starts a fresh session every run, so an agent that runs
// it and goes away leaves one behind each time. The CLI marks such a session in
// session.json (`created_by: "library"`); the helper never writes that field.
// The helper's sweep closes a marked session once it owns no reviews and its
// agent has been quiet for CATALOG.LIBRARY_SESSION_IDLE_MS: no live monitor
// heartbeat and no lahe command in that window. A session that has gained a
// review, or was taken over, is left alone.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = require("../../src/shared/protocol.js");
const stateDir = require("../../src/service/state_dir.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");
const sessionCommand = require("../../src/cli/commands/session.js");
const library = require("../../src/cli/commands/library.js");
const { onFreePort } = require("../helpers/free_port.js");

const C = protocol.CATALOG;
const T0 = Date.parse("2026-09-29T16:00:00.000Z");

function tempDir() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-library-autoclose-")));
}

test("the CLI marks a session bare lahe library started, and not one it was given", async (t) => {
  const dir = tempDir();
  const { port } = await onFreePort((p) => sessionCommand.startHelper(dir, p));
  t.after(async () => { await sessionCommand.stopVerifiedHelper(dir); });
  const out = [];
  await library.run(["--state-dir", dir, "--port", String(port), "--json"], { stdout: (x) => out.push(x), stderr: () => {} });
  const made = JSON.parse(out.join("").trim()).session;
  const store = agentSessions.createStore({ dir });
  assert.equal(store.read(made).created_by, C.CREATED_BY_LIBRARY);
  store.create({ id: "s_mine" });
  await library.run(["--session", "s_mine", "--state-dir", dir, "--port", String(port)], { stdout: () => {}, stderr: () => {} });
  assert.equal(store.read("s_mine").created_by, undefined, "a session passed with --session is not marked");
});

test("the helper's timer runs this sweep too", async (t) => {
  const service = require("../../src/service/index.js");
  const dir = tempDir();
  const ticks = [];
  const schedule = (fn, ms) => { ticks.push({ fn, ms }); return { unref() {} }; };
  const store = agentSessions.createStore({ dir, now: () => new Date(T0).toISOString() });
  store.create({ id: "s_lib", created_by: C.CREATED_BY_LIBRARY });
  const clock = { now: T0 };
  const helper = await service.serve({ port: 0, stateDir: dir, quiet: true, now: () => clock.now, schedule });
  t.after(() => helper.close());
  clock.now = T0 + C.LIBRARY_SESSION_IDLE_MS;
  await ticks[0].fn();
  assert.ok(agentSessions.createStore({ dir }).read("s_lib").closed_at, "closed by the timer's run");
  assert.ok(fs.existsSync(stateDir.readyPath(dir)), "the helper itself stays up");
});

test("an always-on helper is not asked to stop when the sweep closes the last session", async (t) => {
  const service = require("../../src/service/index.js");
  const ran = [];
  for (const alwaysOn of [false, true]) {
    const dir = tempDir();
    const store = agentSessions.createStore({ dir, now: () => new Date(T0).toISOString() });
    store.create({ id: "s_lib", created_by: C.CREATED_BY_LIBRARY });
    const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, quiet: true, alwaysOn, now: () => T0, schedule: () => ({ unref() {} }) });
    t.after(() => helper.close());
    await helper.sweepLibrarySessions(T0 + C.LIBRARY_SESSION_IDLE_MS);
    ran.push(fs.existsSync(stateDir.stopWhenQuietPath(dir)));
  }
  assert.deepEqual(ran, [true, false]);
});

// The sweep's rules are pinned in test/unit/server/library/idle-sessions.test.ts.
// What is left here needs a command or a real helper.

test("in the helper, a sweep's longest turn does not grow with the sessions, and it stats no review", async (t) => {
  const service = require("../../src/service/index.js");
  const { countFsCalls } = require("../helpers/fs_calls.js");
  const cost = async (count) => {
    const dir = tempDir();
    const store = agentSessions.createStore({ dir, now: () => new Date(T0).toISOString() });
    store.create({ id: "s_lib", created_by: C.CREATED_BY_LIBRARY });
    for (let i = 0; i < count; i += 1) store.create({ id: "s_" + i });
    const log = logModule.createEventLog({ dir });
    const reviews = reviewsModule.createReviews({ dir, log });
    for (let i = 0; i < count; i += 1) reviews.create({ id: "r_" + i, agent_session_id: "s_" + i });
    const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, quiet: true, now: () => T0, schedule: () => ({ unref() {} }) });
    t.after(() => helper.close());
    await helper.sweepLibrarySessions(T0);
    return countFsCalls(() => helper.sweepLibrarySessions(T0));
  };
  const few = await cost(100);
  const many = await cost(400);
  assert.ok(many.longestTurn <= few.longestTurn * 1.1, many.longestTurn + " calls in one turn, against " + few.longestTurn);
  assert.ok(many.calls < 400 * 2, "one look a session: " + many.calls);
});
