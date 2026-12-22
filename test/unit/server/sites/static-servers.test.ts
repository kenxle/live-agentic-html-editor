/*
 * read-when: Changing src/server/sites/static-servers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import * as staticServers from "../../../../src/server/sites/static-servers.ts";
import type { PageServerRecord, ProbeAnswer, RecordsHeld } from "../../../../src/server/sites/static-servers.ts";

const { RETIRED_REASON, allRecords, coveragePath, recordsInto, spellingsOf, stopLeftovers } = staticServers;

const STARTED = "2026-09-01T00:00:00.000Z";

function tempState(t: TestContext): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-old-servers-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function folderOf(dir: string, session: string): string {
  return path.join(dir, "agent-sessions", session, "static-servers");
}

function writeRecord(dir: string, session: string, id: string, more: Readonly<Record<string, unknown>> = {}): string {
  fs.mkdirSync(folderOf(dir, session), { recursive: true });
  const file = path.join(folderOf(dir, session), id + ".json");
  const record = { schema: 1, id, instance: "inst_" + id, root: dir, started_at: STARTED, stopped_at: null, ...more };
  fs.writeFileSync(file, JSON.stringify(record));
  return file;
}

function stored(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(typeof parsed === "object" && parsed !== null);
  return { ...parsed };
}

function ids(records: readonly PageServerRecord[]): unknown[] {
  return records.map((record) => record.meta["id"]).sort();
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function child(t: TestContext, script: string): Promise<{ pid: number; said: string }> {
  const spawned = childProcess.spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => {
    spawned.kill("SIGKILL");
  });
  const said = await new Promise<string>((resolve) => {
    spawned.stdout.once("data", (chunk: Buffer) => {
      resolve(chunk.toString("utf8").trim());
    });
  });
  assert.ok(spawned.pid !== undefined);
  return { pid: spawned.pid, said };
}

function answering(status: number, body: string): http.Server {
  return http.createServer().on("request", (request: http.IncomingMessage, response: http.ServerResponse) => {
    request.resume();
    response.writeHead(status).end(body);
  });
}

const SLEEPER = "setInterval(() => {}, 1000); console.log('up');";
const DEAF = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('up');";

async function pageServer(t: TestContext, id: string): Promise<{ pid: number; port: number }> {
  const { pid, said } = await child(
    t,
    "const http = require('http');" +
      "const server = http.createServer((req, res) => { res.end(JSON.stringify(" +
      `{ id: '${id}', instance: 'inst_${id}', started_at: '${STARTED}', pid: process.pid })); });` +
      "server.listen(0, '127.0.0.1', () => console.log(server.address().port));"
  );
  return { pid, port: Number(said) };
}

async function listening(t: TestContext, server: net.Server): Promise<number> {
  const sockets = new Set<net.Socket>();
  server.on("connection", (socket) => sockets.add(socket));
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

test("every record of every session is read, and nothing else", (t) => {
  const dir = tempState(t);
  writeRecord(dir, "s_a", "ss_one");
  writeRecord(dir, "s_b", "ss_two");
  writeRecord(dir, "s_b", "ss_other_schema", { schema: 2 });
  writeRecord(dir, "s_b", "ss_no_root", { root: 7 });
  writeRecord(dir, "s_b", "not_a_record");
  fs.writeFileSync(path.join(folderOf(dir, "s_b"), "ss_torn.json"), "{");
  fs.mkdirSync(path.join(dir, "agent-sessions", "bad name"), { recursive: true });
  fs.mkdirSync(path.join(dir, "agent-sessions", "s_empty"));
  const writes = t.mock.method(fs, "writeFileSync");
  const records = allRecords(dir);
  assert.deepEqual(ids(records), ["ss_one", "ss_two"]);
  assert.equal(records.find((record) => record.meta["id"] === "ss_one")?.file, path.join(folderOf(dir, "s_a"), "ss_one.json"));
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(allRecords(path.join(dir, "nowhere")), []);
});

test("the walk in slices stops after each count of sessions and gives the same records in the same order", (t) => {
  const dir = tempState(t);
  for (const session of ["s_1", "s_2", "s_3", "s_4", "s_5"]) writeRecord(dir, session, "ss_" + session);
  const out: PageServerRecord[] = [];
  const lengths: number[] = [];
  const walk = recordsInto(out, dir, 2);
  while (walk.next().done !== true) lengths.push(out.length);
  assert.deepEqual(lengths, [2, 4]);
  assert.deepEqual(out, allRecords(dir));
});

test("with what was held, an unchanged session costs one lstat, a changed one is read, a gone one gives none", (t) => {
  const dir = tempState(t);
  writeRecord(dir, "s_a", "ss_one");
  writeRecord(dir, "s_b", "ss_two");
  fs.mkdirSync(path.join(dir, "agent-sessions", "s_none"));
  const held: RecordsHeld = new Map();
  assert.deepEqual(ids(allRecords(dir, held)), ["ss_one", "ss_two"]);

  const lstats = t.mock.method(fs, "lstatSync");
  const listings = t.mock.method(fs, "readdirSync");
  const reads = t.mock.method(fs, "readFileSync");
  assert.deepEqual(ids(allRecords(dir, held)), ["ss_one", "ss_two"]);
  assert.equal(lstats.mock.calls.filter((call) => String(call.arguments[0]).endsWith("static-servers")).length, 3);
  assert.equal(listings.mock.callCount(), 1);
  assert.equal(reads.mock.callCount(), 0);
  t.mock.restoreAll();

  writeRecord(dir, "s_a", "ss_three");
  fs.utimesSync(folderOf(dir, "s_a"), new Date(), new Date(Date.now() + 5000));
  fs.rmSync(folderOf(dir, "s_b"), { recursive: true });
  assert.deepEqual(ids(allRecords(dir, held)), ["ss_one", "ss_three"]);
});

test("closing a record changes its folder, so what was held is never stale after it", async (t) => {
  const dir = tempState(t);
  writeRecord(dir, "s_a", "ss_one");
  const past = new Date(Date.parse(STARTED));
  fs.utimesSync(folderOf(dir, "s_a"), past, past);
  const held: RecordsHeld = new Map();
  assert.equal(allRecords(dir, held)[0]?.meta["stopped_at"], null);
  await stopLeftovers(dir);
  assert.equal(allRecords(dir, held)[0]?.meta["stop_reason"], RETIRED_REASON);
});

test("a file's spellings are its absolute path, and its real path when that differs", (t) => {
  const dir = tempState(t);
  fs.writeFileSync(path.join(dir, "real.html"), "");
  fs.symlinkSync(path.join(dir, "real.html"), path.join(dir, "link.html"));
  assert.deepEqual(spellingsOf(path.join(dir, "link.html")), [path.join(dir, "link.html"), path.join(dir, "real.html")]);
  assert.deepEqual(spellingsOf(dir + "/./real.html"), [path.join(dir, "real.html")]);
  assert.deepEqual(spellingsOf(path.join(dir, "gone")), [path.join(dir, "gone")]);
});

test("a file's path on an old server comes from the root, then the logical root, then the mounts in order", () => {
  const meta = {
    root: "/r/root",
    logical_root: "/r/logical",
    mounts: { "/m1/": "/r/shared", "/m2/": "/r/shared/inner", "/bad/": 7, "/empty/": "" }
  };
  assert.equal(coveragePath(meta, ["/r/root/a b/c#.html"]), "/a%20b/c%23.html");
  assert.equal(coveragePath(meta, ["/r/root"]), "/");
  assert.equal(coveragePath(meta, ["/x/link", "/r/logical/p.html"]), "/p.html");
  assert.equal(coveragePath(meta, ["/r/shared/inner/p.html"]), "/m1/inner/p.html");
  assert.equal(coveragePath(meta, ["/r/rootless/p.html"]), null);
  assert.equal(coveragePath({}, ["/r/root/a"]), null);
});

test("working out coverage touches no disk", (t) => {
  const spellings = ["/r/root/p.html"];
  const real = t.mock.method(fs, "realpathSync");
  for (let i = 0; i < 100; i += 1) assert.equal(coveragePath({ root: "/r/root" }, spellings), "/p.html");
  assert.equal(real.mock.callCount(), 0);
});

test("the server that proves it is the recorded one is stopped, its record closed, and it counts", async (t) => {
  const dir = tempState(t);
  const server = await pageServer(t, "ss_old");
  const file = writeRecord(dir, "s_a", "ss_old", { pid: server.pid, port: server.port, extra: "kept" });
  assert.equal(await stopLeftovers(dir), 1);
  assert.equal(alive(server.pid), false);
  const closed = stored(file);
  assert.equal(closed["stop_reason"], RETIRED_REASON);
  assert.equal(typeof closed["stopped_at"], "string");
  assert.equal(closed["extra"], "kept");
  assert.deepEqual(fs.readdirSync(folderOf(dir, "s_a")), ["ss_old.json"]);
});

test("a server with another identity is not touched, and its record is closed", async (t) => {
  const dir = tempState(t);
  const stranger = await pageServer(t, "ss_other");
  const file = writeRecord(dir, "s_a", "ss_old", { pid: stranger.pid, port: stranger.port });
  assert.equal(await stopLeftovers(dir), 0);
  assert.equal(alive(stranger.pid), true);
  assert.equal(stored(file)["stop_reason"], RETIRED_REASON);
});

test("refused, not 200, not JSON and no usable port are all someone else: untouched and closed", async (t) => {
  const dir = tempState(t);
  const { pid } = await child(t, SLEEPER);
  const closed = net.createServer();
  const refusedPort = await listening(t, closed);
  await new Promise((resolve) => closed.close(resolve));
  const missing = await listening(t, answering(404, "{}"));
  const words = await listening(t, answering(200, "hello"));
  const huge = await listening(t, answering(200, "x".repeat(70 * 1024)));
  const files = [refusedPort, missing, words, huge, 700000, "80"].map((port, i) =>
    writeRecord(dir, "s_a", "ss_" + String(i), { pid, port })
  );
  assert.equal(await stopLeftovers(dir), 0);
  assert.equal(alive(pid), true);
  for (const file of files) assert.equal(stored(file)["stop_reason"], RETIRED_REASON, file);
});

test("no answer in time, or a broken connection, leaves the record open for the next start", async (t) => {
  const dir = tempState(t);
  const { pid } = await child(t, SLEEPER);
  const silent = await listening(t, net.createServer());
  const broken = await listening(
    t,
    net.createServer((socket) => socket.destroy())
  );
  const trickle = await listening(
    t,
    http.createServer().on("request", (request: http.IncomingMessage, response: http.ServerResponse) => {
      request.resume();
      response.writeHead(200);
      const timer = setInterval(() => response.write(" "), 10);
      response.on("close", () => {
        clearInterval(timer);
      });
    })
  );
  const files = [silent, broken, trickle].map((port, i) => writeRecord(dir, "s_a", "ss_" + String(i), { pid, port }));
  assert.equal(await stopLeftovers(dir, { limitMs: 200 }), 0);
  assert.equal(alive(pid), true);
  for (const file of files) assert.equal(stored(file)["stopped_at"], null, file);
});

test("a recorded pid that is not running, or is not a pid, gets no request and its record is closed", async (t) => {
  const dir = tempState(t);
  const gone = await child(t, "console.log('up')");
  while (alive(gone.pid)) await new Promise((resolve) => setImmediate(resolve));
  const files = [gone.pid, 0, -1, 1.5, "12"].map((pid, i) => writeRecord(dir, "s_a", "ss_" + String(i), { pid, port: 1 }));
  let probes = 0;
  const signals = t.mock.method(process, "kill");
  const stopped = await stopLeftovers(dir, {
    probe: () => {
      probes += 1;
      return Promise.resolve<ProbeAnswer>("ours");
    }
  });
  assert.equal(stopped, 0);
  assert.equal(probes, 0);
  assert.ok(signals.mock.calls.every((call) => call.arguments[1] === 0));
  for (const file of files) assert.equal(stored(file)["stop_reason"], RETIRED_REASON, file);
});

test("a server still running after the wait keeps its record open and does not count", async (t) => {
  const dir = tempState(t);
  const { pid } = await child(t, DEAF);
  const file = writeRecord(dir, "s_a", "ss_deaf", { pid, port: 1 });
  const stopped = await stopLeftovers(dir, { probe: () => Promise.resolve<ProbeAnswer>("ours"), waitMs: 250 });
  assert.equal(stopped, 0);
  assert.equal(alive(pid), true);
  assert.equal(stored(file)["stopped_at"], null);
});

test("the records a caller already read are used, closed ones are skipped, and one closed meanwhile is left alone", async (t) => {
  const dir = tempState(t);
  const done = writeRecord(dir, "s_a", "ss_done", { stopped_at: "earlier" });
  const meanwhile = writeRecord(dir, "s_a", "ss_meanwhile");
  const records = allRecords(dir);
  fs.writeFileSync(meanwhile, JSON.stringify({ stopped_at: "by another" }));
  const unread = writeRecord(dir, "s_b", "ss_unread");
  await stopLeftovers(dir, { records });
  assert.deepEqual(stored(done)["stop_reason"], undefined);
  assert.deepEqual(stored(meanwhile), { stopped_at: "by another" });
  assert.equal(stored(unread)["stopped_at"], null);
});

test("a record that cannot be written is left for the next start", async (t) => {
  const dir = tempState(t);
  const file = writeRecord(dir, "s_a", "ss_one");
  t.mock.method(fs, "renameSync", () => {
    throw new Error("read-only");
  });
  assert.equal(await stopLeftovers(dir), 0);
  assert.equal(stored(file)["stopped_at"], null);
});

test("other work runs between one record and the next", async (t) => {
  const dir = tempState(t);
  for (const id of ["ss_1", "ss_2", "ss_3"]) writeRecord(dir, "s_a", id);
  const records = allRecords(dir);
  let turns = 0;
  let counting = true;
  const count = (): void => {
    turns += 1;
    if (counting) setImmediate(count);
  };
  setImmediate(count);
  await stopLeftovers(dir, { records });
  counting = false;
  assert.ok(turns >= 3, String(turns));
});

test("the module exports nothing that starts a page server", () => {
  assert.deepEqual(Object.keys(staticServers).sort(), [
    "RETIRED_REASON",
    "SCHEMA",
    "allRecords",
    "coveragePath",
    "recordsInto",
    "spellingsOf",
    "stopLeftovers"
  ]);
});
