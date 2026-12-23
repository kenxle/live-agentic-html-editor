/*
 * read-when: Sending a request to a server of a test's own, or to a running server, from a TypeScript test.
 */

import { spawnSync } from "node:child_process";
import http from "node:http";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

export interface Sent {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly text: string;
}

export interface Asked {
  readonly path: string;
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string | number>>;
  readonly body?: string | Buffer;
}

export function ask(port: number, asked: Asked): Promise<Sent> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: asked.path,
        method: asked.method ?? "GET",
        headers: asked.headers ?? {},
        agent: false
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") });
        });
      }
    );
    req.on("error", reject);
    req.end(asked.body);
  });
}

export async function until(what: () => boolean): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!what()) {
    if (Date.now() > deadline) throw new Error("waited a minute for " + what.toString());
    await sleep(2);
  }
}

export async function listening(t: TestContext, listener: http.RequestListener): Promise<number> {
  const server = http.createServer(listener);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      })
  );
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  return address.port;
}

export function askAndLeave(requests: readonly Readonly<Record<string, unknown>>[]): void {
  const asked = spawnSync(
    process.execPath,
    [
      "-e",
      `
      const http = require("node:http");
      const requests = JSON.parse(process.argv[1]);
      let left = requests.length;
      requests.forEach((one) => {
        const req = http.request(Object.assign({ host: "127.0.0.1", agent: false }, one));
        req.on("error", () => {});
        req.on("finish", () => req.socket.end(() => { left -= 1; if (!left) process.exit(0); }));
        req.end(one.body);
      });
    `,
      JSON.stringify(requests)
    ],
    { timeout: 60_000 }
  );
  if (asked.status !== 0) throw new Error(String(asked.stderr));
}
