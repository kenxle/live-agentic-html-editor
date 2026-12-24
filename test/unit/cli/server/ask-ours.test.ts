/*
 * read-when: Changing src/cli/server/ask-ours.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { askOurs, UNPROVED } from "../../../../src/cli/server/ask-ours.ts";
import { HEADER } from "../../../../src/contract/headers.ts";
import { route } from "../../../../src/contract/routes.ts";
import { anotherProcess, folder, limits, listening, record, says, sharedPort, STARTED } from "./rig.ts";
import type { Answer } from "./rig.ts";

const SECRET = "the-secret";

function keeping(seen: string[], health: Answer, answer: Answer): Answer {
  return (response, nth, request) => {
    if (request.url === route("health").path) {
      health(response, nth, request);
      return;
    }
    const sent = request.headers[HEADER.CLI_SECRET];
    if (typeof sent === "string") seen.push(sent);
    answer(response, nth, request);
  };
}

const yes: Answer = (response) => {
  response.end(JSON.stringify({ done: true }));
};

function question(dir: string, port: number): Parameters<typeof askOurs>[0] {
  return { dir, port, route: "site.bind", about: "site.bind", headers: { [HEADER.CLI_SECRET]: SECRET }, body: {} };
}

describe("a secret goes only to the server that service.json names", () => {
  test("the server on record gets the question", async (t) => {
    const dir = folder(t);
    const seen: string[] = [];
    const server = await listening(t, keeping(seen, says(dir), yes));
    record(dir, server.port, process.pid);
    assert.deepEqual(await askOurs(question(dir, server.port)), { state: "answered", body: { done: true } });
    assert.deepEqual(seen, [SECRET]);
  });

  const strangers: readonly (readonly [string, Answer])[] = [
    ["only says ok", (response) => response.end('{"ok":true}')],
    ["copies the contract number", (response) => response.end('{"ok":true,"service_contract":17,"started_at":"2027-01-01T00:00:00.000Z"}')],
    ["speaks for no helper", (response) => response.writeHead(404).end("no")]
  ];
  for (const [name, health] of strangers) {
    test("a program that " + name + " gets nothing", async (t) => {
      limits(t, { identifyMs: 300 });
      const dir = folder(t);
      const seen: string[] = [];
      const server = await listening(t, keeping(seen, health, yes));
      record(dir, server.port, process.pid);
      assert.deepEqual(await askOurs(question(dir, server.port)), { state: "silent", why: UNPROVED });
      assert.deepEqual(seen, []);
    });
  }

  test("a program that repeats the answer of a server that has ended gets nothing", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const seen: string[] = [];
    const gone = anotherProcess(t);
    const program = await listening(t, keeping(seen, says(dir), yes));
    record(dir, program.port, gone.pid);
    await new Promise((resolve) => {
      gone.once("exit", resolve);
      gone.kill("SIGKILL");
    });
    assert.deepEqual(await askOurs(question(dir, program.port)), { state: "silent", why: UNPROVED });
    assert.deepEqual(await askOurs(question(dir, program.port), { ok: true, started_at: STARTED }), { state: "silent", why: UNPROVED });
    assert.deepEqual(seen, []);
  });

  test("a program that repeats the answer of a server on another port gets nothing", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const seen: string[] = [];
    const program = await listening(t, keeping(seen, says(dir), yes));
    record(dir, await sharedPort(), process.pid);
    assert.deepEqual(await askOurs(question(dir, program.port)), { state: "silent", why: UNPROVED });
    assert.deepEqual(seen, []);
  });

  test("a program that takes the port between two tries gets nothing", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const seen: string[] = [];
    let ours = true;
    const health: Answer = (response, nth, request) => {
      if (ours) says(dir)(response, nth, request);
      else response.end('{"ok":true}');
    };
    const server = await listening(t, keeping(seen, health, (response) => {
      ours = false;
      response.writeHead(503).end();
    }));
    record(dir, server.port, process.pid);
    assert.equal((await askOurs(question(dir, server.port))).state, "silent");
    assert.deepEqual(seen, [SECRET], "the real server got it once, and nobody after that");
  });

  test("a look that was made just now is proof for the first try, and only for that one", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const seen: string[] = [];
    const server = await listening(t, keeping(seen, (response) => response.end('{"ok":true}'), (response) => {
      response.writeHead(503).end();
    }));
    record(dir, server.port, process.pid);
    assert.equal((await askOurs(question(dir, server.port), { ok: true, started_at: STARTED })).state, "silent");
    assert.deepEqual(seen, [SECRET]);
    await askOurs(question(dir, server.port), { ok: true });
    assert.deepEqual(seen, [SECRET], "a look at somebody else is none");
  });

  test("a server that is still writing its file again is waited for", async (t) => {
    const dir = folder(t);
    const seen: string[] = [];
    let looks = 0;
    const server = await listening(t, keeping(seen, (response, nth, request) => {
      looks += 1;
      if (looks === 3) record(dir, server.port, process.pid);
      says(dir)(response, nth, request);
    }, yes));
    assert.equal((await askOurs(question(dir, server.port))).state, "answered");
    assert.ok(looks >= 3);
  });

  test("a server that says it is starting has longer", async (t) => {
    limits(t, { identifyMs: 50 });
    const dir = folder(t);
    let looks = 0;
    const server = await listening(t, keeping([], (response, nth, request) => {
      looks += 1;
      says(dir, looks < 5 ? { starting: true } : {})(response, nth, request);
    }, yes));
    record(dir, server.port, process.pid);
    assert.equal((await askOurs(question(dir, server.port))).state, "answered");
  });

  test("nobody on the port is said at once", async (t) => {
    const dir = folder(t);
    assert.deepEqual(await askOurs(question(dir, await sharedPort())), { state: "nobody" });
  });
});
