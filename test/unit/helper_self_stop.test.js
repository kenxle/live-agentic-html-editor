// read-when: Changing how the helper stops itself once nothing needs it (src/service/self_stop.js), or when its tests fail.

// The helper stops itself once nothing needs it (src/service/self_stop.js).
//
// WHY. The last `lahe session close` leaves the helper running when a review
// page is open or the Library polled in the last two minutes. Nothing used to
// stop it after that, so every test run that closed its session with a page
// still open left one helper behind for good: 1,892 of them on one Mac, about
// 12 GB resident. Two rules now:
//
//   1. A deferred final close leaves stop-when-quiet.json in the state dir.
//      The helper stops itself once there is no open session, no open review
//      window and no Library poll for the whole grace window (two minutes).
//      An open session disarms the ask.
//   2. A helper whose state directory is gone (or replaced) stops at once.
//
// The rules are tested in test/unit/server/system/self-stop.test.ts, with an
// injected clock. The process tests here start a real helper on a free port and a
// temp state dir, never 7817 and never the real state dir.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/server-address.ts"), require("../../src/contract/agent-commands.ts"));
const service = require("../../src/server/main.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const selfStop = require("../../src/server/system/self-stop.ts");
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const sessionCommand = require("../../src/cli/commands/session.ts");
const { startOwnServer } = require("../helpers/own_server.js");
const { pollUntil } = require("../helpers/poll.js");
const { onFreePort } = require("../helpers/free_port.js");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");

function tempState() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-self-stop-")));
  const dir = path.join(root, "state");
  fs.mkdirSync(dir, { recursive: true });
  return { root, dir };
}

function ask(dir, atMs) {
  fs.writeFileSync(stateDir.stopWhenQuietPath(dir), JSON.stringify({ asked_at: new Date(atMs).toISOString() }));
}

test("in process: serve() with a stop-when-quiet ask closes itself and reports why", async (t) => {
  const w = tempState();
  let reason = null;
  const { result: helper } = await onFreePort((port) => service.serve({
    port,
    stateDir: w.dir,
    quiet: true,
    selfStopGraceMs: 150,
    selfStopSweepMs: 25,
    onSelfStop: (why) => { reason = why; }
  }));
  t.after(() => helper.close());
  ask(w.dir, Date.now());
  await pollUntil(() => reason, { message: "the helper to stop itself", timeoutMs: 5000 });
  assert.equal(reason, selfStop.REASON.QUIET);
  assert.equal(await service.probeHealth(protocol.DEFAULT_HOST, helper.port), null, "the listener is closed");
});

/** One open session and a real helper process, started the way the CLI starts one. */
async function realHelper(t) {
  const w = tempState();
  const store = agentSessions.createStore({ dir: w.dir });
  store.create({ id: "s_last" });
  const saved = { grace: process.env.LAHE_SELF_STOP_GRACE_MS, sweep: process.env.LAHE_SELF_STOP_SWEEP_MS };
  process.env.LAHE_SELF_STOP_GRACE_MS = "300";
  process.env.LAHE_SELF_STOP_SWEEP_MS = "50";
  t.after(() => {
    if (saved.grace === undefined) delete process.env.LAHE_SELF_STOP_GRACE_MS;
    else process.env.LAHE_SELF_STOP_GRACE_MS = saved.grace;
    if (saved.sweep === undefined) delete process.env.LAHE_SELF_STOP_SWEEP_MS;
    else process.env.LAHE_SELF_STOP_SWEEP_MS = saved.sweep;
  });
  const { port } = await onFreePort((p) => startOwnServer(w.dir, p));
  const pid = JSON.parse(fs.readFileSync(stateDir.readyPath(w.dir), "utf8")).pid;
  // Whatever the test proves, this helper does not outlive it.
  t.after(() => stopTempHelpers(w.dir));
  return Object.assign(w, { port, pid, store });
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code !== "ESRCH"; }
}

test("a real helper kept up by an open page stops itself once the page is gone", async (t) => {
  const w = await realHelper(t);
  // A page held a window a moment ago: the last close leaves the helper up.
  const nowMs = Date.now();
  fs.writeFileSync(stateDir.windowsPath(w.dir), JSON.stringify({
    version: 1,
    sessions: { r_held: { window_id: "w", session_secret: "s", since: new Date(nowMs).toISOString(), since_ms: nowMs - 1000, last_seen: nowMs - 1000 } }
  }));
  const out = [];
  const code = await sessionCommand.run(["close", "s_last", "--state-dir", w.dir], { stdout: (x) => out.push(x), stderr: (x) => out.push(x), now: nowMs });
  assert.equal(code, protocol.CLI_EXIT.OK, out.join(""));
  assert.match(out.join(""), /shared helper left running for an open review page/);
  assert.ok(fs.existsSync(stateDir.stopWhenQuietPath(w.dir)), "the close asked the helper to stop once quiet");
  // The helper never saw that window (it was written behind its back), so it
  // is quiet now and goes after the short grace.
  await pollUntil(() => !alive(w.pid), { message: "the helper process to exit", timeoutMs: 10000 });
  assert.equal(await service.probeHealth(protocol.DEFAULT_HOST, w.port), null);
});

test("a real helper exits when its state directory is removed", async (t) => {
  const w = await realHelper(t);
  assert.ok(alive(w.pid));
  fs.rmSync(w.root, { recursive: true, force: true });
  await pollUntil(() => !alive(w.pid), { message: "the helper process to exit", timeoutMs: 10000 });
});

