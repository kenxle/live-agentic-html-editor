/*
 * read-when: Changing src/cli/server/stop-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { STOP_WAIT_MS, stopServer } from "../../../../src/cli/server/stop-server.ts";
import { anotherProcess, folder, sharedPort, helperLog, limits, listening, record, says } from "./rig.ts";

interface World {
  readonly dir: string;
  readonly port: number;
  readonly process: ReturnType<typeof anotherProcess>;
}

async function world(t: TestContext, health: Record<string, unknown> = {}, script?: string): Promise<World> {
  const dir = folder(t);
  const server = await listening(t, says(dir, health));
  const its = anotherProcess(t, script);
  record(dir, server.port, its.pid);
  return { dir, port: server.port, process: its };
}

function runs(child: World["process"]): boolean {
  return child.exitCode === null && child.signalCode === null;
}

test("the server on record is asked to end, and the log says first who asked and why", async (t) => {
  const w = await world(t);
  assert.deepEqual(await stopServer(w.dir, "the test is over", "s_1"), { state: "stopped" });
  assert.match(
    helperLog(w.dir),
    new RegExp("stopping the helper \\(pid " + String(w.process.pid) + "\\): `lahe` \\(pid \\d+, agent session s_1\\) asked, because the test is over\n$")
  );
});

test("a number that another program has now is not signalled: the start time in the file is not the server's", async (t) => {
  const w = await world(t, { started_at: "2026-12-23T11:11:11.000Z" });
  assert.deepEqual(await stopServer(w.dir, "x"), { state: "not-ours" });
  assert.ok(runs(w.process));
  assert.equal(helperLog(w.dir), "");
});

test("a server of another folder is not signalled, whatever the file says", async (t) => {
  const w = await world(t, { state_id: "another" });
  assert.deepEqual(await stopServer(w.dir, "x"), { state: "not-ours" });
  assert.ok(runs(w.process));
});

test("a copy of a state folder does not stop the server of the first one", async (t) => {
  const w = await world(t);
  const copy = path.join(folder(t), "copy");
  fs.cpSync(w.dir, copy, { recursive: true });
  assert.deepEqual(await stopServer(copy, "x"), { state: "not-ours" });
  assert.ok(runs(w.process));
});

test("a process that this account may not signal is not ours", async (t) => {
  const w = await world(t);
  const sent: unknown[] = [];
  t.mock.method(process, "kill", (...asked: readonly unknown[]) => {
    sent.push(asked[1]);
    throw Object.assign(new Error("not permitted"), { code: "EPERM" });
  });
  assert.deepEqual(await stopServer(w.dir, "x"), { state: "not-ours" });
  assert.deepEqual(sent, [0]);
});

test("a silent server is left alone, and so is one that says it is starting", async (t) => {
  limits(t, { tryMs: 100, totalMs: 300 });
  const dir = folder(t);
  const its = anotherProcess(t);
  const silent = await listening(t, () => undefined);
  record(dir, silent.port, its.pid);
  const stopped = await stopServer(dir, "x");
  assert.equal(stopped.state, "silent");
  assert.equal(stopped.port, silent.port);
  const starting = await listening(t, says(dir, { starting: true }));
  record(dir, starting.port, its.pid);
  assert.deepEqual(await stopServer(dir, "x"), { state: "silent", port: starting.port, why: "it is still starting" });
  assert.ok(runs(its));
});

test("there is nothing to stop with no file, with nobody on its port, or with a stranger there", async (t) => {
  const dir = folder(t);
  assert.deepEqual(await stopServer(dir, "x"), { state: "none" });
  const its = anotherProcess(t);
  record(dir, await sharedPort(), its.pid);
  assert.deepEqual(await stopServer(dir, "x"), { state: "none" });
  const stranger = await listening(t, (response) => {
    response.end("hello");
  });
  record(dir, stranger.port, its.pid);
  assert.deepEqual(await stopServer(dir, "x"), { state: "none" });
  assert.ok(runs(its));
});

test("a server that is slow to exit gets a minute, and the command says when that was not enough", async (t) => {
  assert.ok(STOP_WAIT_MS >= 60000);
  const w = await world(t, {}, 'process.on("SIGTERM", () => {}); process.stdout.write("up"); setInterval(() => {}, 1000)');
  await new Promise((resolve) => w.process.stdout?.once("data", resolve));
  const now = Date.now.bind(Date);
  let looks = 0;
  t.mock.method(Date, "now", () => {
    if (helperLog(w.dir).includes("stopping")) looks += 1;
    return now() + (looks > 1 ? STOP_WAIT_MS : 0);
  });
  assert.deepEqual(await stopServer(w.dir, "x"), { state: "failed", why: "the helper did not stop within 60 seconds" });
  assert.ok(runs(w.process), "it was asked, and not ended by force");
});
