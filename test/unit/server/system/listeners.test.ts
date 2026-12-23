/*
 * read-when: Changing src/server/system/listeners.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createListeners, PortTaken } from "../../../../src/server/system/listeners.ts";
import type { Listeners, ListenersOptions } from "../../../../src/server/system/listeners.ts";

const IPV6 = Object.values(os.networkInterfaces()).some((list) => list?.some((one) => one.address === "::1") === true);
const BESIDE = IPV6 ? "::1" : process.platform === "linux" ? "127.0.0.2" : null;
const NOT_HERE = "2001:db8::1";

interface Made {
  readonly listeners: Listeners;
  readonly lines: string[];
}

function made(t: TestContext, more: Partial<ListenersOptions> = {}): Made {
  const lines: string[] = [];
  const listeners = createListeners({
    host: "127.0.0.1",
    port: 0,
    pagesPort: 0,
    answer: (kind) => (request, response) => response.end(request.method === "GET" ? kind : ""),
    log: { helperLog: (line) => lines.push(line) },
    ...more
  });
  t.after(() => listeners.close());
  return { listeners, lines };
}

async function holding(t: TestContext, host: string, port = 0): Promise<number> {
  const holder = net.createServer();
  await new Promise<void>((resolve, reject) => {
    holder.once("error", reject);
    holder.listen({ host, port, ipv6Only: true }, resolve);
  });
  t.after(() => holder.close());
  const at = holder.address();
  assert.ok(at !== null && typeof at === "object");
  return at.port;
}

function taken(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      resolve(false);
    });
  });
}

function refusal(check: (error: PortTaken) => void): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof PortTaken);
    check(error);
    return true;
  };
}

async function textAt(host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    http
      .get({ host, port, agent: false }, (response) => {
        let text = "";
        response.setEncoding("utf8").on("data", (part: string) => (text += part));
        response.on("end", () => {
          resolve(text);
        });
      })
      .on("error", reject);
  });
}

test("each port answers as its own kind, on 127.0.0.1 and beside it on ::1, and on nothing else", async (t) => {
  const { listeners, lines } = made(t);
  const { port, pagesPort } = await listeners.bind();
  assert.equal(await textAt("127.0.0.1", port), "api");
  assert.equal(await textAt("127.0.0.1", pagesPort), "pages");
  const hosts = IPV6 ? ["127.0.0.1", "::1"] : ["127.0.0.1"];
  if (IPV6) {
    assert.equal(await textAt("::1", port), "api");
    assert.equal(await textAt("::1", pagesPort), "pages");
    assert.deepEqual(lines, []);
  }
  assert.deepEqual(listeners.addresses(), [
    ...hosts.map((address) => ({ kind: "api", address, port })),
    ...hosts.map((address) => ({ kind: "pages", address, port: pagesPort }))
  ]);
  assert.equal(listeners.servers("pages").length, hosts.length);
});

test("an API port that is taken is the system's own error, and nothing is bound", async (t) => {
  const port = await holding(t, "127.0.0.1");
  const { listeners, lines } = made(t, { port });
  await assert.rejects(listeners.bind(), { code: "EADDRINUSE" });
  assert.deepEqual(listeners.addresses(), []);
  assert.deepEqual(lines, []);
});

test("a pages port that is taken says which port, and gives back the API port", async (t) => {
  const pagesPort = await holding(t, "127.0.0.1");
  const answered: string[] = [];
  const { listeners, lines } = made(t, { pagesPort, answer: (kind) => () => answered.push(kind) });
  const bound = t.mock.method(net.Server.prototype, "listen");
  const message = "the pages port " + String(pagesPort) + " is taken by another program, so the helper did not start";
  await assert.rejects(
    listeners.bind(),
    refusal((error) => {
      assert.equal(error.message, message);
      assert.equal(error.code, "EADDRINUSE");
      assert.equal(error.pagesPort, pagesPort);
    })
  );
  assert.equal(lines.at(-1), message);
  assert.deepEqual(listeners.addresses(), []);
  assert.ok(bound.mock.callCount() >= 2);
  for (const call of bound.mock.calls) {
    const server = call.this;
    assert.ok(server instanceof net.Server);
    assert.equal(server.listening, false, "every port it took is given back");
  }
});

test("another failure of the pages port says what it was", async (t) => {
  const { listeners } = made(t, { pagesPort: 70000 });
  await assert.rejects(
    listeners.bind(),
    refusal((error) => {
      assert.match(error.message, /^could not listen for pages on port 70000: /);
      assert.equal(error.pagesPort, 70000);
    })
  );
});

test("a machine with no ::1 is served on 127.0.0.1 alone, with a line for each port", async (t) => {
  const { listeners, lines } = made(t, { ipv6Loopback: NOT_HERE });
  const { port, pagesPort } = await listeners.bind();
  assert.deepEqual(
    listeners.addresses().map((one) => one.address),
    ["127.0.0.1", "127.0.0.1"]
  );
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", new RegExp("^could not listen on \\[2001:db8::1\\]:" + String(port) + " for the api port \\(E[A-Z]+\\); still serving on 127\\.0\\.0\\.1$"));
  assert.match(lines[1] ?? "", new RegExp(":" + String(pagesPort) + " for the pages port "));
});

test("a ::1 that another program holds stops the start and gives back every port", async (t) => {
  if (BESIDE === null) {
    t.skip("this machine has no second loopback address");
    return;
  }
  const port = await holding(t, BESIDE);
  const pages = made(t, { pagesPort: port, ipv6Loopback: BESIDE });
  await assert.rejects(
    pages.listeners.bind(),
    refusal((error) => {
      assert.equal(error.code, "LAHE_IPV6_TAKEN");
      assert.equal(error.pagesPort, port);
      assert.match(error.message, new RegExp("^\\[" + BESIDE + "\\]:" + String(port) + " \\(the pages port on IPv6\\) is taken by another program, so the helper did not start"));
      assert.equal(pages.lines.at(-1), error.message);
    })
  );
  assert.equal(await taken(port), false);
  assert.deepEqual(pages.listeners.addresses(), []);
  const api = made(t, { port, ipv6Loopback: BESIDE });
  await assert.rejects(
    api.listeners.bind(),
    refusal((error) => {
      assert.equal(error.code, "LAHE_IPV6_TAKEN");
      assert.equal(error.pagesPort, null);
    })
  );
  assert.equal(await taken(port), false);
});

test("a host that was asked for gets no ::1 beside its API port", async (t) => {
  const { listeners } = made(t, { host: "127.0.0.2" });
  await listeners.bind().then(
    () => {
      assert.deepEqual(
        listeners.addresses().flatMap((one) => (one.kind === "api" ? [one.address] : [])),
        ["127.0.0.2"]
      );
    },
    (error: unknown) => {
      assert.ok(error instanceof Error && "code" in error && error.code === "EADDRNOTAVAIL");
      t.skip("this machine has 127.0.0.1 only");
    }
  );
});

test("an error of a port that is open is one line for each reason, however often it comes", async (t) => {
  const { listeners, lines } = made(t, { ipv6Loopback: NOT_HERE });
  await listeners.bind();
  const [server] = listeners.servers("api");
  for (let i = 0; i < 3; i += 1) server?.emit("error", Object.assign(new Error("accept"), { code: "EMFILE" }));
  assert.deepEqual(lines.slice(2), ["the api port could not take a connection: EMFILE"]);
});

test("close ends the connections that are open, and may be called again", async (t) => {
  const { listeners } = made(t, { answer: () => () => undefined });
  const { port } = await listeners.bind();
  const waiting = textAt("127.0.0.1", port);
  const cut = assert.rejects(waiting, { code: "ECONNRESET" });
  await new Promise((resolve) => {
    listeners.servers("api")[0]?.once("request", resolve);
  });
  await listeners.close();
  await cut;
  await listeners.close();
  assert.equal(await taken(port), false);
});
