/*
 * read-when: Changing src/cli/watch/codex-start.ts, or when one of these tests fails.
 * not-for: The real, detached watcher; see test/unit/codex_monitor.test.js.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { startCodexWatcher } from "../../../../src/cli/watch/codex-start.ts";
import type { CodexSeams } from "../../../../src/cli/watch/codex-start.ts";
import { parseWatch } from "../../../../src/cli/watch/watch-args.ts";
import { commandBlock } from "../../../../src/server/sessions/command-block.ts";
import { world } from "../status/rig.ts";

const THREAD = "11111111-2222-3333-4444-555555555555";
const ABLE: CodexSeams = { canQueue: () => Promise.resolve(null), probeDaemon: () => Promise.resolve() };

async function start(dir: string, env: NodeJS.ProcessEnv, seams: CodexSeams = ABLE): Promise<{ readonly code: number; readonly err: string }> {
  const parsed = parseWatch(["--session", "s_codex", "--codex"]);
  assert.equal(parsed.state, "ok");
  let err = "";
  const code = await startCodexWatcher(parsed.args, dir, { out: () => assert.fail("no watcher started"), err: (text) => { err += text; } }, env, seams);
  return { code, err };
}

test("Codex mode refuses missing conversation identity without starting a foreground wait", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_codex" });
  for (const env of [{}, { CODEX_THREAD_ID: "../x" }, { CODEX_SESSION_ID: "x" }]) {
    assert.deepEqual(await start(dir, env), {
      code: 4,
      err: "lahe monitor --codex: CODEX_THREAD_ID must name the current Codex conversation. No foreground wait was started.\n"
    });
  }
  assert.equal(fs.existsSync(path.join(dir, "codex-monitors")), false);
});

test("the printed setup instructions release Codex turns", (t) => {
  const block = commandBlock({ dir: world(t).dir, session: "s_codex" });
  assert.match(block, /Codex: add --codex/);
  assert.doesNotMatch(block, /foreground pending exec/);
});

test("a takeover during capability checks cannot bind the old conversation to the new revision", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_codex" });
  const ran = await start(dir, { CODEX_THREAD_ID: THREAD }, {
    ...ABLE,
    probeDaemon: () => {
      sessions.takeover("s_codex");
      return Promise.resolve();
    }
  });
  assert.equal(ran.code, 6);
  assert.match(ran.err, /changed hands/);
  assert.equal(sessions.readMonitor("s_codex"), null);
});

test("capability and socket errors fail without a watcher or foreground fallback", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_codex" });
  const old = await start(dir, { CODEX_THREAD_ID: THREAD }, { ...ABLE, canQueue: () => Promise.resolve("old CLI") });
  const denied = await start(dir, { CODEX_THREAD_ID: THREAD }, { ...ABLE, probeDaemon: () => Promise.reject(new Error("socket denied")) });
  const tail = ". Requires codex queue and access to the existing local Codex daemon. No foreground wait was started.\n";
  assert.deepEqual(old, { code: 4, err: "lahe monitor --codex: old CLI" + tail });
  assert.deepEqual(denied, { code: 4, err: "lahe monitor --codex: socket denied" + tail });
  assert.equal(sessions.readMonitor("s_codex"), null);
  assert.deepEqual(fs.readdirSync(path.join(dir, "codex-monitors")), [], "no lock is left");
});

test("a session that another host watches is refused, however old that monitor's heartbeat", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_codex" });
  sessions.writeMonitor("s_codex", { pid: process.ppid, handoff_rev: 0 });
  const ran = await start(dir, { CODEX_THREAD_ID: THREAD });
  assert.equal(ran.code, 4);
  assert.match(ran.err, /session s_codex already has another live monitor; stop it before changing hosts/);
});
