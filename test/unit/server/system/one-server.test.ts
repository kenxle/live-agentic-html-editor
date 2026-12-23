/*
 * read-when: Changing src/server/system/one-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { otherServerOf } from "../../../../src/server/system/one-server.ts";

const ID = "0123456789abcdef0123456789abcdef";
const STARTED = "2026-12-23T00:00:00.000Z";
const ASKED_PORT = 7817;

type Answer = (response: http.ServerResponse, nth: number) => void;

interface World {
  readonly dir: string;
  readonly pid: number;
  asked: number;
}

function says(health: Record<string, unknown>): Answer {
  return (response) => {
    response.end(JSON.stringify({ ok: true, started_at: STARTED, state_id: ID, ...health }));
  };
}

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-one-server-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function names(dir: string, port: number, pid: number, more: Record<string, unknown> = {}): void {
  fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ port, pid, started_at: STARTED, state_dir: fs.realpathSync(dir), ...more }));
}

function anotherProcess(t: TestContext): number {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  assert.ok(child.pid !== undefined);
  return child.pid;
}

function goneProcess(): number {
  return spawnSync(process.execPath, ["-e", ""]).pid;
}

async function answering(t: TestContext, answer: Answer): Promise<World & { readonly port: number }> {
  const world = { dir: folder(t), pid: anotherProcess(t), asked: 0, port: 0 };
  const server = http.createServer((request, response) => {
    request.resume();
    world.asked += 1;
    answer(response, world.asked);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = server.address();
  assert.ok(at !== null && typeof at === "object");
  world.port = at.port;
  names(world.dir, at.port, world.pid);
  return world;
}

test("a live server of this folder on another port is found, once it has answered twice", async (t) => {
  const world = await answering(t, says({}));
  assert.deepEqual(await otherServerOf(world.dir, ID, ASKED_PORT), { port: world.port, pid: world.pid });
  assert.equal(world.asked, 2);
});

test("a server that is just ending is none: it answered once and then was gone", async (t) => {
  const world = await answering(t, (response, nth) => {
    if (nth === 1) says({})(response, nth);
    else response.destroy();
  });
  assert.equal(await otherServerOf(world.dir, ID, ASKED_PORT), null);
  assert.equal(world.asked, 2);
});

const NO_PROOF: readonly (readonly [string, Answer])[] = [
  ["of another folder", says({ state_id: "f".repeat(32) })],
  ["too old to say which folder it has", says({ state_id: undefined })],
  ["that is not the one the file names", says({ started_at: "2026-12-23T00:00:01.000Z" })],
  ["that is still starting", says({ starting: true, started_at: "2026-12-23T00:00:01.000Z" })],
  ["that is no server of Lahe's", (response) => response.end("hello")],
  ["that refuses", (response) => response.writeHead(500).end()],
  ["that drops the connection", (response) => response.destroy()],
  ["longer than any answer of health", (response) => response.end(JSON.stringify({ ok: true, state_id: ID, started_at: STARTED, more: "x".repeat(70_000) }))]
];

for (const [what, answer] of NO_PROOF) {
  test("an answer " + what + " proves nothing", async (t) => {
    const world = await answering(t, answer);
    assert.equal(await otherServerOf(world.dir, ID, ASKED_PORT), null);
    assert.equal(world.asked, 1);
  });
}

test("a server that answers too late proves nothing, and holds the start for no longer than the limit", async (t) => {
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    assert.equal(ms, 1000);
    const limit = new AbortController();
    setImmediate(() => {
      limit.abort();
    });
    return limit.signal;
  });
  const world = await answering(t, () => undefined);
  assert.equal(await otherServerOf(world.dir, ID, ASKED_PORT), null);
});

test("a file that names nobody else asks nobody", async (t) => {
  const world = await answering(t, says({}));
  const none = async (why: string, id: string | null = ID, port: number = ASKED_PORT): Promise<void> => {
    assert.equal(await otherServerOf(world.dir, id, port), null, why);
    assert.equal(world.asked, 0, why);
  };
  await none("the same port: the port itself decides", ID, world.port);
  await none("a folder with no id yet", null);
  names(world.dir, world.port, goneProcess());
  await none("a process that is gone, as after a crash");
  names(world.dir, world.port, process.pid);
  await none("this very process, whose number the last server had");
  names(world.dir, world.port, world.pid, { state_dir: undefined });
  await none("a server too old to say where its folder is");
  const copy = folder(t);
  names(copy, world.port, world.pid, { state_dir: fs.realpathSync(world.dir) });
  assert.equal(await otherServerOf(copy, ID, ASKED_PORT), null, "a copy of a folder, which has the id and the file of the first");
  assert.equal(world.asked, 0);
  fs.writeFileSync(path.join(world.dir, "service.json"), '{"port": ' + String(world.port) + ', "pid": ');
  await none("a torn file");
  fs.rmSync(path.join(world.dir, "service.json"));
  await none("no file");
});

test("a process number that another program has now, with nobody on the port, is no server", async (t) => {
  const dir = folder(t);
  const world = await answering(t, says({}));
  names(dir, 1, world.pid);
  assert.equal(await otherServerOf(dir, ID, ASKED_PORT), null);
  names(dir, 99999999, world.pid);
  assert.equal(await otherServerOf(dir, ID, ASKED_PORT), null, "a port that is none");
});

test("a program on the port cannot send the question on to another address", async (t) => {
  const real = await answering(t, says({}));
  const sender = await answering(t, (response) => response.writeHead(302, { location: "http://127.0.0.1:" + String(real.port) + "/" }).end());
  assert.equal(await otherServerOf(sender.dir, ID, ASKED_PORT), null);
  assert.equal(real.asked, 0);
});

test("a process of another account is not this folder's server", async (t) => {
  const world = await answering(t, says({}));
  t.mock.method(process, "kill", (pid: number, signal: number) => {
    assert.deepEqual([pid, signal], [world.pid, 0]);
    throw Object.assign(new Error("not permitted"), { code: "EPERM" });
  });
  const found = await otherServerOf(world.dir, ID, ASKED_PORT);
  t.mock.restoreAll();
  assert.equal(found, null);
  assert.equal(world.asked, 0);
});
