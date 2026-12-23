/*
 * read-when: Changing how a test picks a port for the helper it starts, or when a helper in a test finds its port taken.
 */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const service = require("../../src/service/index.js");
const { freePort, freeUdpPort, ownHelper, portInUse } = require("../helpers/free_port.js");

// The systems hand out ports by themselves from 32768 (Linux) or 49152 (macOS,
// Windows) upward, for every connection a program opens.
const FIRST_HANDED_OUT = 32768;

test("a free port is one the system never hands out by itself", async () => {
  for (let i = 0; i < 50; i += 1) {
    const port = await freePort();
    assert.ok(port >= 20000 && port < FIRST_HANDED_OUT, "port " + port);
    assert.equal(await portInUse(port), false);
  }
});

test("a port in use is not given", async (t) => {
  const net = require("node:net");
  const taken = await freePort();
  const server = net.createServer();
  await new Promise((resolve) => server.listen(taken, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const offered = [taken, taken + 1];
  const port = await freePort(() => offered.shift());
  assert.equal(port, taken + 1);
});

test("a free UDP port is one the system never hands out by itself, and one in use is not given", async (t) => {
  const dgram = require("node:dgram");
  const taken = await freeUdpPort();
  assert.ok(taken >= 20000 && taken < FIRST_HANDED_OUT, "port " + taken);
  const socket = dgram.createSocket("udp4");
  await new Promise((resolve) => socket.bind(taken, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => socket.close(resolve)));
  const offered = [taken, taken + 1];
  const port = await freeUdpPort(() => offered.shift());
  assert.equal(port, taken + 1);
});

test("another folder's helper on the same port is not taken for the test's own", async (t) => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-own-helper-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const theirs = path.join(root, "theirs");
  const mine = path.join(root, "mine");
  const running = await service.serve({ port: 0, pagesPort: 0, stateDir: theirs });
  t.after(() => running.close());

  assert.equal(await ownHelper(mine, running.port), null, "no service.json in my folder yet");
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, "service.json"), JSON.stringify({ port: running.port, started_at: "2026-01-01T00:00:00.000Z" }));
  assert.equal(await ownHelper(mine, running.port), null, "an earlier helper's file in my folder");
  assert.ok(await ownHelper(theirs, running.port));
});

test("no file under test/ but the shared helper has a port picker of its own", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const tests = path.join(__dirname, "..");
  // Run by nothing: the record of how a bug was first reproduced.
  const neverRun = path.join("fixtures", "free_writing", "r14_repro_reference.js");
  const shared = path.join("helpers", "free_port.js");
  // A function named as a picker, or a listener on port 0 that is closed to
  // hand its port on. A server on port 0 that stays open is neither.
  const picker = [
    /\bfunction\s+free(Udp|Tcp)?Port\b/,
    /\b(listen|bind)\(0\b[\s\S]{0,300}?\.close\(\s*(resolve\b|function\b|\(\)\s*=>)[\s\S]{0,80}?\b(resolve\((port|p)\)|return (\w+\.)?port\b)/
  ];
  const found = fs.readdirSync(tests, { recursive: true })
    .filter((name) => /\.[cm]?[jt]s$/.test(name) && name !== shared && name !== neverRun)
    .filter((name) => {
      const text = fs.readFileSync(path.join(tests, name), "utf8");
      return picker.some((shape) => shape.test(text));
    })
    .sort();
  assert.deepEqual(found, [], "use test/helpers/free_port.js in:\n" + found.join("\n"));
});
