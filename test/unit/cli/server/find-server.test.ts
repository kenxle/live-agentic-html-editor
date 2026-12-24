/*
 * read-when: Changing src/cli/server/find-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { findAnswering, findServer, isOnRecord, lookOnce, serverPort, whyUnusable } from "../../../../src/cli/server/find-server.ts";
import { DEFAULT_PORT } from "../../../../src/contract/helper-address.ts";
import { folder, sharedPort, helperLog, limits, listening, record, says, speaking, STARTED } from "./rig.ts";
import type { Answer } from "./rig.ts";

function html(status: number): Answer {
  return (response) => {
    response.writeHead(status, { "content-type": "text/html" }).end("<p>something else</p>");
  };
}

describe("what is on the port", () => {
  test("ours, asked once", async (t) => {
    const dir = folder(t);
    const server = await listening(t, says(dir));
    const found = await findServer(dir, server.port);
    assert.equal(found.state, "ours");
    assert.equal(found.health.started_at, STARTED);
    assert.equal(server.asked(), 1);
    assert.equal(helperLog(dir), "");
  });

  test("ours, from before servers said whose they are", async (t) => {
    const dir = folder(t);
    const server = await listening(t, says(dir, { state_id: undefined }));
    assert.equal((await findServer(dir, server.port)).state, "ours");
  });

  test("another folder's, also while it is starting", async (t) => {
    const dir = folder(t);
    const other = folder(t);
    for (const more of [{}, { starting: true }]) {
      const server = await listening(t, says(other, more));
      const found = await findServer(dir, server.port);
      assert.equal(found.state, "other-folder");
      assert.match(
        whyUnusable(dir, server.port, found),
        /uses a different state folder than .*use another --port$/
      );
    }
  });

  test("nobody", async (t) => {
    assert.deepEqual(await findServer(folder(t), await sharedPort()), { state: "none" });
  });

  test("something that takes the connection and says nothing: never nobody, and never a stranger", async (t) => {
    limits(t, { tryMs: 100, totalMs: 500 });
    const dir = folder(t);
    const server = await listening(t, () => undefined);
    const found = await findServer(dir, server.port);
    assert.equal(found.state, "silent");
    assert.match(
      whyUnusable(dir, server.port, found),
      /^the helper on 127\.0\.0\.1:\d+ is there and did not answer \(\d tries, the last one TIMEOUT\)\. It was left running, so run the same command again$/
    );
    await assert.rejects(findAnswering(dir, server.port), /did not answer/);
  });

  const strangers: readonly (readonly [string, Answer])[] = [
    ["a page", html(200)],
    ["a missing page", html(404)],
    ["a failure", html(500)],
    [
      "a redirect",
      (response): void => {
        response.writeHead(302, { location: "/elsewhere" }).end();
      }
    ],
    [
      "JSON that is not ours",
      (response): void => {
        response.end('{"ok":"yes"}');
      }
    ]
  ];
  for (const [what, answer] of strangers) {
    test("a stranger that answers with " + what + " is known after two answers", async (t) => {
      const dir = folder(t);
      const server = await listening(t, answer);
      const found = await findServer(dir, server.port);
      assert.deepEqual(found, { state: "stranger" });
      assert.equal(server.asked(), 2);
      await assert.rejects(findAnswering(dir, server.port), {
        message: "port " + String(server.port) + " is taken by something that is not a lahe helper. Free it, or use --port <n>"
      });
    });
  }

  test("a stranger that does not speak HTTP", async (t) => {
    assert.deepEqual(await findServer(folder(t), await speaking(t, "-ERR unknown command\r\n")), { state: "stranger" });
  });
});

describe("a server under load", () => {
  test("one odd answer does not make it a stranger", async (t) => {
    const dir = folder(t);
    const server = await listening(t, (response, nth, request) => {
      (nth === 1 ? html(503) : says(dir))(response, nth, request);
    });
    assert.equal((await findServer(dir, server.port)).state, "ours");
  });

  test("a late answer is waited for, and a dropped connection is asked again", async (t) => {
    limits(t, { tryMs: 200, totalMs: 20000 });
    const dir = folder(t);
    const server = await listening(t, (response, nth, request) => {
      if (nth === 1) return;
      if (nth === 2) response.socket?.resetAndDestroy();
      else says(dir)(response, nth, request);
    });
    assert.equal((await findServer(dir, server.port)).state, "ours");
    assert.equal(server.asked(), 3);
  });

  test("one that is starting is waited for beyond the time of a silent one, as long as it says so", async (t) => {
    limits(t, { totalMs: 300, startingMs: 60000 });
    const dir = folder(t);
    const server = await listening(t, (response, nth, request) => {
      says(dir, nth < 5 ? { starting: true } : {})(response, nth, request);
    });
    assert.equal((await findServer(dir, server.port, { startingMs: 60000 })).state, "ours");
    assert.equal(server.asked(), 5);
  });

  test("one that never stops starting is given up on, and said to be starting", async (t) => {
    limits(t, { totalMs: 300, startingMs: 600 });
    const dir = folder(t);
    const server = await listening(t, says(dir, { starting: true }));
    await assert.rejects(findAnswering(dir, server.port), {
      message: "the helper on 127.0.0.1:" + String(server.port) + " is still starting. It was left running, so run the same command again"
    });
  });

  test("one look asks once, and leaves no line in the log", async (t) => {
    limits(t, { tryMs: 100 });
    const dir = folder(t);
    const server = await listening(t, () => undefined);
    assert.deepEqual(await lookOnce(dir, server.port), { state: "silent", why: "TIMEOUT" });
    assert.equal(server.asked(), 1);
    assert.equal(helperLog(dir), "");
  });
});

test("the port is the one that was named, else the one on record, else the usual one", (t) => {
  const dir = folder(t);
  assert.equal(serverPort(dir, null), DEFAULT_PORT);
  record(dir, 4321, process.pid);
  assert.equal(serverPort(dir, null), 4321);
  assert.equal(serverPort(dir, 5000), 5000);
});

test("a server is the one on record when its start time and its port are, and its process is there", (t) => {
  const dir = folder(t);
  const health = { ok: true, started_at: STARTED } as const;
  assert.equal(isOnRecord(dir, 4321, health), false);
  record(dir, 4321, process.pid);
  assert.equal(isOnRecord(dir, 4321, health), true);
  assert.equal(isOnRecord(dir, 4321, { ok: true }), false);
  assert.equal(isOnRecord(dir, 4322, health), false);
  t.mock.method(process, "kill", () => {
    throw new Error("ESRCH");
  });
  assert.equal(isOnRecord(dir, 4321, health), false);
});
