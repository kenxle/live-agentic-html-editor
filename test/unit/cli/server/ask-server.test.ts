/*
 * read-when: Changing src/cli/server/ask-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, askOnce, caller, createPatience } from "../../../../src/cli/server/ask-server.ts";
import type { Question } from "../../../../src/cli/server/ask-server.ts";
import { folder, sharedPort, helperLog, limits, listening, speaking, until } from "./rig.ts";

function health(dir: string, port: number, more: Partial<Question> = {}): Question {
  return { dir, port, route: "health", about: "health", ...more };
}

test("a try that starts before the time is up gets its full time to be answered", async (t) => {
  const totalMs = 2000;
  const began = Date.now();
  const server = await listening(t, (response, nth) => {
    if (nth === 1) {
      response.socket?.resetAndDestroy();
      return;
    }
    void until(() => Date.now() > began + totalMs, "the total to pass").then(() => {
      response.end(JSON.stringify({ ok: true }));
    });
  });
  const dir = folder(t);
  assert.deepEqual(await ask(health(dir, server.port, { totalMs })), { state: "answered", body: { ok: true } });
  assert.equal(server.asked(), 2);
  assert.match(helperLog(dir), /asked the helper for health: try 1 failed after \d+ ms: ECONNRESET\n.*answered on try 2/);
});

test("a server that takes the connection and says nothing is silent, after more than one try and not for ever", async (t) => {
  limits(t, { tryMs: 100, totalMs: 600 });
  const server = await listening(t, () => undefined);
  const asked = await ask(health(folder(t), server.port));
  assert.equal(asked.state, "silent");
  assert.match(asked.why, /^\d tries, the last one TIMEOUT$/);
  assert.ok(server.asked() > 1);
});

test("an answer that never ends has the time of one try, and what is kept of it has a limit", async (t) => {
  limits(t, { tryMs: 30000 });
  let gone = false;
  const server = await listening(t, (response) => {
    response.on("error", () => undefined);
    response.on("close", () => {
      gone = true;
    });
    const more = (): void => {
      if (!gone) response.write("x".repeat(16384), () => setImmediate(more));
    };
    more();
  });
  assert.deepEqual(await askOnce({ port: server.port, route: "health" }, 30000), { state: "answer", status: 200, body: null });
  await until(() => gone, "the connection to be closed");
});

test("a redirect is an answer and nobody follows it", async (t) => {
  const other = await listening(t, (response) => {
    response.end("{}");
  });
  const server = await listening(t, (response) => {
    response.writeHead(302, { location: "http://127.0.0.1:" + String(other.port) + "/" }).end();
  });
  assert.deepEqual(await ask(health(folder(t), server.port)), { state: "refused", status: 302, code: null, why: "status 302" });
  assert.equal(other.asked(), 0);
});

test("a refusal is not asked again, and says its code and its reason", async (t) => {
  const server = await listening(t, (response) => {
    response.writeHead(403).end(JSON.stringify({ error: { code: "PROTO_NOT_OWNER", detail: "not yours" } }));
  });
  assert.deepEqual(await ask(health(folder(t), server.port)), { state: "refused", status: 403, code: "PROTO_NOT_OWNER", why: "not yours" });
  assert.equal(server.asked(), 1);
});

test("a server's own failure is asked again, unless any answer will do", async (t) => {
  limits(t, { totalMs: 600 });
  const server = await listening(t, (response) => {
    response.writeHead(503).end();
  });
  const dir = folder(t);
  assert.deepEqual(await ask(health(dir, server.port, { anyAnswer: true })), { state: "refused", status: 503, code: null, why: "status 503" });
  assert.equal(server.asked(), 1);
  assert.equal((await ask(health(dir, server.port))).state, "silent");
  assert.ok(server.asked() > 2);
});

test("nobody on the port is known at once, and leaves no line in the log", async (t) => {
  const dir = folder(t);
  assert.deepEqual(await ask(health(dir, await sharedPort())), { state: "nobody" });
  assert.equal(helperLog(dir), "");
});

test("a program that does not speak HTTP is not asked again", async (t) => {
  const asked = await ask(health(folder(t), await speaking(t, "SSH-2.0-OpenSSH_9.9\r\n")));
  assert.equal(asked.state, "refused");
});

test("the name of the caller holds none of its arguments", () => {
  assert.equal(caller("s_1"), "`lahe` (pid " + String(process.pid) + ", agent session s_1)");
  assert.equal(caller(), "`lahe` (pid " + String(process.pid) + ")");
});

test("many reads share one allowance, and an answer costs none of it", async (t) => {
  limits(t, { tryMs: 50, totalMs: 400 });
  const patience = createPatience();
  assert.equal(await patience.ask(() => Promise.resolve("read")), "read");
  assert.equal(patience.silent, null);
  let tries = 0;
  const never = (signal: AbortSignal): Promise<string> => {
    tries += 1;
    const aborted = Promise.withResolvers<string>();
    signal.addEventListener("abort", () => {
      aborted.reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    });
    return aborted.promise;
  };
  assert.equal(await patience.ask(never), null);
  assert.equal(patience.silent, "TIMEOUT");
  assert.ok(tries > 1);
  await assert.rejects(
    patience.ask(() => Promise.reject(new Error("not a matter of time"))),
    /not a matter of time/
  );
});
