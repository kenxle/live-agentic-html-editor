/*
 * read-when: Writing a test of src/cli/server/ that needs a made-up server on a port, a state folder or a look at the processes on it.
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { LIMITS } from "../../../../src/cli/server/ask-server.ts";
import { SERVICE_CONTRACT } from "../../../../src/contract/service-contract.ts";
import { stateToken } from "../../../../src/server/system/state-id.ts";

export const STARTED = "2026-12-23T00:00:00.000Z";

export type Answer = (response: http.ServerResponse, nth: number, request: http.IncomingMessage) => void;

export interface Port {
  readonly port: number;
  asked(): number;
  close(): Promise<void>;
}

const load = createRequire(import.meta.url);

export async function freePort(): Promise<number> {
  const helpers: unknown = load("../../../helpers/free_port.js");
  assert.ok(typeof helpers === "object" && helpers !== null);
  const pick: unknown = Reflect.get(helpers, "freePort");
  assert.ok(typeof pick === "function");
  const port: unknown = await Reflect.apply(pick, undefined, []);
  assert.ok(typeof port === "number");
  return port;
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function until(what: () => boolean | Promise<boolean>, message: string): Promise<void> {
  const ends = Date.now() + 60000;
  while (!(await what())) {
    assert.ok(Date.now() < ends, "waited for a minute for " + message);
    await pause(20);
  }
}

export function limits(t: TestContext, shorter: Partial<typeof LIMITS>): void {
  const kept = { ...LIMITS };
  Object.assign(LIMITS, shorter);
  t.after(() => {
    Object.assign(LIMITS, kept);
  });
}

export function folder(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-cli-server-")));
  t.after(async () => {
    await endServersOn(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

export function serversOn(dir: string): number[] {
  return execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes("lahe.js serve") && line.includes(dir))
    .map((line) => Number.parseInt(line, 10));
}

async function endServersOn(dir: string): Promise<void> {
  for (const pid of serversOn(dir)) process.kill(pid, "SIGKILL");
  await until(() => serversOn(dir).length === 0, "the servers of this test to end");
}

export function helperLog(dir: string): string {
  const file = path.join(dir, "helper.log");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

export function record(dir: string, port: number, pid: number, more: Record<string, unknown> = {}): void {
  fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ port, pid, started_at: STARTED, state_dir: fs.realpathSync(dir), ...more }));
}

export function says(dir: string, more: Record<string, unknown> = {}): Answer {
  const health = { ok: true, started_at: STARTED, state_id: stateToken(dir), service_contract: SERVICE_CONTRACT, always_on: false, ...more };
  return (response) => {
    response.end(JSON.stringify(health));
  };
}

export async function listening(t: TestContext, answer: Answer, onPort = 0): Promise<Port> {
  let asked = 0;
  const server = http.createServer((request, response) => {
    request.resume();
    asked += 1;
    answer(response, asked, request);
  });
  await new Promise<void>((resolve) => server.listen(onPort, "127.0.0.1", resolve));
  const close = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeAllConnections();
    });
  t.after(close);
  const at = server.address();
  assert.ok(at !== null && typeof at === "object");
  return { port: at.port, asked: () => asked, close };
}

export async function speaking(t: TestContext, words: string): Promise<number> {
  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => undefined);
    socket.write(words);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    for (const socket of sockets) socket.destroy();
  });
  const at = server.address();
  assert.ok(at !== null && typeof at === "object");
  return at.port;
}

export function anotherProcess(t: TestContext, script = "setInterval(() => {}, 1000)"): ChildProcess & { readonly pid: number } {
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => child.kill("SIGKILL"));
  const { pid } = child;
  assert.ok(pid !== undefined);
  return Object.assign(child, { pid });
}
