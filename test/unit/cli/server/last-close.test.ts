/*
 * read-when: Changing src/cli/server/last-close.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { closeLastSession } from "../../../../src/cli/server/last-close.ts";
import type { LastClose } from "../../../../src/cli/server/last-close.ts";
import { anotherProcess, folder, sharedPort, limits, listening, record, says } from "./rig.ts";
import type { Answer } from "./rig.ts";

const NOW = Date.parse("2026-12-23T12:00:00.000Z");

interface World {
  readonly dir: string;
  readonly port: number;
  readonly runs: () => boolean;
  readonly close: () => Promise<LastClose>;
  readonly wish: () => unknown;
}

async function world(t: TestContext, answer: (dir: string) => Answer): Promise<World> {
  const dir = folder(t);
  const server = await listening(t, answer(dir));
  const its = anotherProcess(t);
  record(dir, server.port, its.pid);
  return {
    dir,
    port: server.port,
    runs: () => its.exitCode === null && its.signalCode === null,
    close: () => closeLastSession(dir, "s_1", NOW, "the test closed it"),
    wish: () => wishOf(dir)
  };
}

function wishOf(dir: string): unknown {
  const file = path.join(dir, "stop-when-quiet.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function windowSeen(dir: string, at: number): void {
  const one = { window_id: "w", session_secret: "s", since: new Date(at).toISOString(), since_ms: at, last_seen: at };
  fs.writeFileSync(path.join(dir, "windows.json"), JSON.stringify({ version: 1, sessions: { r_1: one } }));
}

test("a server nobody uses is stopped", async (t) => {
  const w = await world(t, says);
  windowSeen(w.dir, NOW - 121000);
  assert.deepEqual(await w.close(), { server: "stopped" });
  assert.equal(w.runs(), false);
  assert.equal(w.wish(), null);
});

test("one that always runs stays, and is not asked to stop later", async (t) => {
  const said = await world(t, (dir) => says(dir, { always_on: true }));
  assert.deepEqual(await said.close(), { server: "left-running", why: ": it is always on" });
  const installed = await world(t, () => () => undefined);
  fs.writeFileSync(path.join(installed.dir, "install.json"), JSON.stringify({ system: "linux", label: "lahe-test-1", port: installed.port }));
  assert.deepEqual(await installed.close(), { server: "left-running", why: ": it is always on" }, "silent, and installed");
  assert.deepEqual([said.runs(), installed.runs(), said.wish(), installed.wish()], [true, true, null, null]);
});

test("a page or the Library that was there in the last two minutes keeps it, with the wish to stop later", async (t) => {
  const page = await world(t, says);
  windowSeen(page.dir, NOW - 119000);
  assert.deepEqual(await page.close(), { server: "left-running", why: " for an open review page" });
  const library = await world(t, (dir) => says(dir, { catalog_seen_at: new Date(NOW - 30000).toISOString() }));
  assert.deepEqual(await library.close(), { server: "left-running", why: ": the Library page polled it 30s ago" });
  assert.deepEqual([page.runs(), library.runs()], [true, true]);
  assert.deepEqual(page.wish(), { asked_at: new Date(NOW).toISOString(), why: "for an open review page" });
  const earlier = await world(t, (dir) => says(dir, { catalog_seen_at: new Date(NOW - 121000).toISOString() }));
  assert.deepEqual(await earlier.close(), { server: "stopped" });
});

test("one that does not answer, or no longer does, stays with the wish to stop later", async (t) => {
  limits(t, { tryMs: 100, totalMs: 300 });
  for (const silentAfter of [0, 1]) {
    const w = await world(t, (dir) => (response, nth, request) => {
      if (nth <= silentAfter) says(dir)(response, nth, request);
    });
    const closed = await w.close();
    assert.equal(closed.server, "left-running");
    assert.match(closed.why, /^: it did not answer \(.*TIMEOUT\), so it was not stopped$/);
    assert.ok(w.runs());
    assert.notEqual(w.wish(), null);
  }
});

test("one that cannot be told from another program is a failure, and stays", async (t) => {
  const w = await world(t, (dir) => says(dir, { started_at: "2026-12-23T11:11:11.000Z" }));
  assert.deepEqual(await w.close(), { server: "failed", why: "refusing to stop an unverified pid from service.json" });
  assert.ok(w.runs());
});

test("none is running: nothing is said of one, and a file that cannot be read leaves the wish", async (t) => {
  const dir = folder(t);
  const close = (): Promise<LastClose> => closeLastSession(dir, "s_1", NOW, "x");
  assert.deepEqual(await close(), { server: "was-not-running" });
  record(dir, await sharedPort(), process.pid);
  assert.deepEqual(await close(), { server: "was-not-running" });
  assert.equal(wishOf(dir), null);
  fs.writeFileSync(path.join(dir, "service.json"), '{"port": 78');
  assert.deepEqual(await close(), { server: "was-not-running" });
  assert.notEqual(wishOf(dir), null);
});
