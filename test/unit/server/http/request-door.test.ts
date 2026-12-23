/*
 * read-when: Changing src/server/http/request-door.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import http from "node:http";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { createDoor } from "../../../../src/server/http/request-door.ts";
import type { Door } from "../../../../src/server/http/request-door.ts";
import { ask, askAndLeave, listening, until } from "./support/wire.ts";

interface Behind {
  readonly door: Door;
  readonly handled: string[];
  readonly arrived: string[];
  readonly told: string[];
  readonly port: number;
}

async function behindADoor(t: TestContext, atOnce: (url: string) => boolean = () => false): Promise<Behind> {
  const handled: string[] = [];
  const arrived: string[] = [];
  const told: string[] = [];
  const door = createDoor({
    whileStarting: (req, res) => {
      if (!atOnce(req.url ?? "")) return false;
      res.end("starting");
      return true;
    },
    arriving: (req) => told.push(req.url ?? "")
  });
  const port = await listening(t, (req, res) => {
    arrived.push(req.url ?? "");
    door.admit(req, res, () => {
      handled.push(req.url ?? "");
      res.end("ok");
    });
  });
  return { door, handled, arrived, told, port };
}

test("a read whose caller left while it waited is not done, and the rest go in order", async (t) => {
  const { door, handled, arrived, port } = await behindADoor(t);
  const left = http.get({ host: "127.0.0.1", port, path: "/left", agent: false });
  left.on("error", () => {});
  await until(() => arrived.length === 1);
  const stayed = [ask(port, { path: "/one" })];
  await until(() => arrived.length === 2);
  stayed.push(ask(port, { path: "/two" }));
  await until(() => arrived.length === 3);
  const closed = new Promise((resolve) => left.on("close", resolve));
  left.destroy();
  await closed;
  stayed.push(ask(port, { path: "/three" }));
  await until(() => arrived.length === 4);
  door.open();
  assert.deepEqual((await Promise.all(stayed)).map((res) => res.text), ["ok", "ok", "ok"]);
  assert.deepEqual(handled, ["/one", "/two", "/three"]);
  assert.equal(door.dropped(), 1);
});

test("callers who gave up during a stall cost nothing when it ends", async (t) => {
  const { door, handled, port } = await behindADoor(t);
  door.open();
  askAndLeave(Array.from({ length: 9 }, (...[, i]) => ({ port, path: "/gone" + String(i) })));
  const res = await ask(port, { path: "/live" });
  assert.equal(res.text, "ok");
  await until(() => handled.length + door.dropped() === 10);
  assert.deepEqual(handled, ["/live"]);
});

test("only what will be carried out whatever happens is told of as it arrives", async (t) => {
  const { door, told, port } = await behindADoor(t);
  door.open();
  await ask(port, { path: "/read" });
  await ask(port, { path: "/head", method: "HEAD" });
  await ask(port, { path: "/post", method: "POST", body: "x" });
  await ask(port, { path: "/options", method: "OPTIONS" });
  assert.deepEqual(told, ["/post", "/options"]);
});

test("what the start answers at once is answered before the door opens, and nothing else is", async (t) => {
  const { door, handled, arrived, port } = await behindADoor(t, (url) => url === "/now");
  assert.equal((await ask(port, { path: "/now" })).text, "starting");
  const waits = ask(port, { path: "/later" });
  await until(() => arrived.length === 2);
  assert.deepEqual(handled, []);
  door.open();
  assert.equal((await waits).text, "ok");
});

test("empty() answers once what waited has been carried out", async (t) => {
  const { door, handled, arrived, port } = await behindADoor(t);
  await door.empty();
  const waits = [ask(port, { path: "/a", method: "POST", body: "1" }), ask(port, { path: "/b", method: "POST", body: "2" })];
  await until(() => arrived.length === 2);
  door.open();
  await door.empty();
  assert.equal(handled.length, 2);
  await Promise.all(waits);
});
