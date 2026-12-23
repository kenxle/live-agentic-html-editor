/*
 * read-when: Changing src/server/http/bodies.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import type { IncomingMessage } from "node:http";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { BODY_MAX_BYTES, createBodies } from "../../../../src/server/http/bodies.ts";
import type { Bodies, ReadBody } from "../../../../src/server/http/bodies.ts";
import { ask, listening, until } from "./support/wire.ts";

interface Reading {
  readonly bodies: Bodies;
  readonly port: number;
  readonly seen: ReadBody[];
  readonly requests: IncomingMessage[];
}

async function reading(t: TestContext, limit: number): Promise<Reading> {
  const bodies = createBodies();
  const seen: ReadBody[] = [];
  const requests: IncomingMessage[] = [];
  const port = await listening(t, (req, res) => {
    requests.push(req);
    void bodies.of(req, limit).then((body) => {
      seen.push(body);
      res.end("done");
    });
  });
  return { bodies, port, seen, requests };
}

function sizeOf(body: ReadBody | undefined): number | string | undefined {
  return body?.state === "read" ? body.bytes.length : body?.state;
}

function chunked(port: number, size: number): Promise<void> {
  return new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port, method: "POST", agent: false }, (res) => {
      res.resume();
      res.on("end", resolve);
    });
    req.on("error", () => {
      resolve();
    });
    req.write(Buffer.alloc(size, 120));
    req.end();
  });
}

test("exactly the limit is read, and one byte more is too large, declared or not", async (t) => {
  for (const declared of [true, false]) {
    const { port, seen } = await reading(t, 1000);
    for (const size of [1000, 1001]) {
      if (declared) await ask(port, { path: "/", method: "POST", body: Buffer.alloc(size, 120), headers: { "content-length": size } });
      else await chunked(port, size);
    }
    await until(() => seen.length === 2);
    assert.deepEqual(seen.map(sizeOf), [1000, "too-large"], "declared: " + String(declared));
  }
});

test("a declared length over the limit is too large before a byte arrives", async (t) => {
  const { port, seen } = await reading(t, 1000);
  const socket = net.connect(port, "127.0.0.1");
  t.after(() => socket.destroy());
  socket.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 1001\r\n\r\n");
  await until(() => seen.length === 1);
  assert.equal(seen[0]?.state, "too-large");
});

test("a body that breaks off says so, and one asked for after its caller left says so too", async (t) => {
  const { port, seen } = await reading(t, BODY_MAX_BYTES);
  const socket = net.connect(port, "127.0.0.1");
  socket.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nhalf");
  await new Promise((resolve) => setTimeout(resolve, 20));
  socket.destroy();
  await until(() => seen.length === 1);
  assert.equal(seen[0]?.state, "broken");

  const late = createBodies();
  const requests: IncomingMessage[] = [];
  const other = await listening(t, (req) => requests.push(req));
  const gone = net.connect(other, "127.0.0.1");
  gone.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nhalf");
  await until(() => requests.length === 1);
  gone.destroy();
  await until(() => requests[0]?.destroyed === true);
  const [req] = requests;
  assert.ok(req !== undefined);
  assert.deepEqual(await late.of(req, 1000), { state: "broken", why: "the connection closed before the body was read" });
});

test("one body is read once, however often it is asked for", async (t) => {
  const { bodies, port, requests } = await reading(t, 1000);
  await ask(port, { path: "/", method: "POST", body: "abc", headers: { "content-length": 3 } });
  const [req] = requests;
  assert.ok(req !== undefined);
  const again = await bodies.of(req, 1000);
  assert.equal(sizeOf(again), 3);
  assert.equal(bodies.begun(), 1);
});

test("a caller who goes on sending long past the limit is cut off", async (t) => {
  const { port, requests } = await reading(t, 1000);
  const socket = net.connect(port, "127.0.0.1");
  t.after(() => socket.destroy());
  const closed = new Promise<void>((resolve) => {
    socket.on("close", () => {
      resolve();
    });
  });
  socket.on("error", () => {});
  socket.resume();
  socket.write("POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n");
  const piece = Buffer.alloc(1024 * 1024, 120);
  for (let i = 0; i < 12 && !socket.destroyed; i += 1) {
    socket.write(piece.length.toString(16) + "\r\n");
    socket.write(piece);
    socket.write("\r\n");
  }
  await closed;
  assert.equal(requests[0]?.destroyed, true);
});
