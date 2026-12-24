/*
 * read-when: A test of a real lahe monitor process fails: its signals, two starts at once, or a host that has gone.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { BIN } from "../../../../src/cli/server/clone.ts";
import { deliveredPath, monitorPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";

const isWindows = process.platform === "win32";

interface Monitor {
  readonly child: childProcess.ChildProcess;
  readonly said: () => string;
  readonly ended: Promise<{ readonly code: unknown; readonly signal: unknown }>;
}

function start(t: TestContext, dir: string): Monitor {
  const env = { ...process.env, CODEX_THREAD_ID: "", CODEX_SESSION_ID: "" };
  const child = childProcess.spawn(process.execPath, [BIN, "monitor", "--session", "s_a", "--interval", "1", "--state-dir", dir], {
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  t.after(() => child.kill("SIGKILL"));
  let out = "";
  child.stdout.on("data", (text) => {
    out += String(text);
  });
  child.stderr.resume();
  const ended = once(child, "exit").then(([code, signal]: unknown[]) => ({ code, signal }));
  return { child, said: () => out, ended };
}

async function until(isSo: () => boolean, what: string): Promise<void> {
  for (let looks = 0; !isSo(); looks += 1) {
    assert.ok(looks < 1200, "waited a minute for " + what);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test("a signal ends a monitor as it always did, and takes the heartbeat along", { skip: isWindows }, async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_a" });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    const monitor = start(t, dir);
    await until(() => sessions.readMonitor("s_a")?.pid === monitor.child.pid, "the heartbeat");
    monitor.child.kill(signal);
    assert.deepEqual(await monitor.ended, { code: null, signal });
    assert.equal(fs.existsSync(monitorPath(dir, "s_a")), false, signal);
  }
});

test("of four that start at once one stays, and the work is told once", { skip: isWindows }, async (t) => {
  const w = world(t);
  w.review("r_a", "s_a");
  const monitors = [1, 2, 3, 4].map(() => start(t, w.dir));
  const running = (): readonly Monitor[] => monitors.filter(({ child }) => child.exitCode === null);
  await until(() => running().length === 1, "three of them to end");
  const [last] = running();
  assert.ok(last);
  assert.equal(monitors.filter(({ child }) => child.exitCode === 4).length, 3);
  assert.equal(w.sessions.readMonitor("s_a")?.pid, last.child.pid);
  w.item("r_a", "c1", "please look");
  assert.deepEqual(await last.ended, { code: 0, signal: null });
  assert.equal(monitors.map(({ said }) => said()).join("").match(/LAHE ACTION REQUIRED/g)?.length, 1);
});

test("a host that has gone is told nothing, so the next monitor tells its own", { skip: isWindows }, async (t) => {
  const w = world(t);
  w.review("r_a", "s_a");
  const monitor = start(t, w.dir);
  await until(() => w.sessions.readMonitor("s_a") !== null, "the heartbeat");
  monitor.child.stdout?.destroy();
  w.item("r_a", "c1", "please look");
  const { code } = await monitor.ended;
  assert.equal(code, 1);
  assert.equal(fs.existsSync(deliveredPath(w.dir, "s_a")), false);
  assert.equal(fs.existsSync(monitorPath(w.dir, "s_a")), false);
  const next = start(t, w.dir);
  assert.deepEqual(await next.ended, { code: 0, signal: null });
  assert.match(next.said(), /1 item waiting/);
});
