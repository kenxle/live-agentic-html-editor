/*
 * read-when: Changing what a lahe command does when this state folder's helper runs on another port than the one it was given, or when something else holds the port.
 */

// A helper refuses to start beside another one on its state folder, on any
// port. So a command that is given another port must not start one and wait for
// it: it says where the helper is, and changes nothing. Real processes and real
// commands; the helper is the same one afterwards.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");

const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const installCommand = Object.assign({}, require("../../src/cli/commands/install.ts"), require("../../src/cli/install/install-parts.ts"));
const loginItem = Object.assign({}, require("../../src/server/system/login-item.ts"), require("../../src/server/system/install-record.ts"));
const service = require("../../src/server/main.ts");
const stateDirModule = require("../../src/server/store/state-dir.ts");
const { freePort, onFreePort, ownHelper, portInUse } = require("../helpers/free_port.js");
const { pollUntil } = require("../helpers/poll.js");
const { tempRoot, writeFile } = require("../helpers/sites_world.js");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const PAGE = "<!doctype html><html><head><title>R</title></head><body><p>One paragraph.</p></body></html>\n";
const ENV = Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" });
// Far below the forty seconds a start is given, on a busy computer too.
const AT_ONCE_MS = 20000;

function folder(t) {
  const root = tempRoot("lahe-another-port-");
  const dir = path.join(root, "state");
  t.after(() => stopTempHelpers(dir));
  const sessions = agentSessions.createStore({ dir });
  sessions.create({ id: "s_work" });
  return { root, dir, sessions, page: writeFile(root, "docs/report.html", PAGE) };
}

function lahe(w, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN].concat(args, ["--state-dir", w.dir]), { env: ENV, encoding: "utf8", timeout: AT_ONCE_MS, killSignal: "SIGKILL" },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, signal: err ? err.signal : null, stdout, stderr }));
  });
}

async function helperOn(w, args) {
  const { port } = await onFreePort(async (free) => {
    spawn(process.execPath, [BIN, "serve", "--port", String(free), "--state-dir", w.dir].concat(args || []), { detached: true, stdio: "ignore", env: ENV }).unref();
    await pollUntil(() => ownHelper(w.dir, free), { timeoutMs: 20000, message: "the helper to answer" });
  });
  return { port, ready: JSON.parse(fs.readFileSync(stateDirModule.readyPath(w.dir), "utf8")) };
}

const reviewsIn = (w) => (fs.existsSync(stateDirModule.reviewsRoot(w.dir)) ? fs.readdirSync(stateDirModule.reviewsRoot(w.dir)) : []);

/** Every command that starts a helper when there is none, given `port`. */
const COMMANDS = [
  ["add", (w, port) => ["add", w.page, "--port", port], 1],
  ["review", (w, port) => ["review", w.page, "--port", port], 1],
  ["write", (w, port) => ["write", path.join(w.root, "docs", "notes.md"), "--port", port], 1],
  ["library", (w, port) => ["library", "--port", port], 2],
  ["serve --restart", (w, port) => ["serve", "--restart", "--port", port], 1],
  ["serve", (w, port) => ["serve", "--port", port], 1],
  ["session takeover", (w, port) => ["session", "takeover", "s_work", "--port", port], 1]
];

describe("the helper of this folder runs on another port", { concurrency: 2 }, () => {
  COMMANDS.forEach(([name, args, code]) => {
    test("lahe " + name + " says where it is, at once, and starts none", async (t) => {
      const w = folder(t);
      const first = await helperOn(w);
      const other = await freePort();
      const before = w.sessions.read("s_work");
      const out = await lahe(w, args(w, String(other)));
      assert.equal(out.signal, null, "it ended by itself\n" + out.stderr);
      assert.equal(out.code, code, out.stdout + out.stderr);
      assert.match(out.stderr, new RegExp("the helper for this state folder is already running on port " + first.port + ", so a second one was not started"));
      if (name !== "serve") assert.match(out.stderr, new RegExp("Run the same command with --port " + first.port + " to use it"));
      assert.equal(await portInUse(other), false);
      assert.equal((await service.probeHealth("127.0.0.1", first.port)).started_at, first.ready.started_at);
      assert.deepEqual(reviewsIn(w), [], "no review was written beside it");
      assert.equal(fs.readFileSync(w.page, "utf8"), PAGE);
      assert.deepEqual(w.sessions.read("s_work"), before);
      assert.deepEqual(w.sessions.openSessions().map((one) => one.id), ["s_work"]);
    });
  });
});

describe("something that is not a helper holds the port", { concurrency: 3 }, () => {
  COMMANDS.forEach(([name, args, code]) => {
    test("lahe " + name + " says so at once", async (t) => {
      const w = folder(t);
      const stranger = http.createServer((req, res) => { res.end("hello"); });
      await new Promise((resolve) => stranger.listen(0, "127.0.0.1", resolve));
      t.after(() => new Promise((resolve) => { stranger.close(resolve); stranger.closeAllConnections(); }));
      const port = stranger.address().port;
      const before = w.sessions.read("s_work");
      const out = await lahe(w, args(w, String(port)));
      assert.equal(out.signal, null, "it ended by itself\n" + out.stderr);
      assert.equal(out.code, code, out.stdout + out.stderr);
      assert.match(out.stderr, new RegExp("port " + port + " is taken by something that is not a lahe helper"));
      assert.deepEqual(reviewsIn(w), []);
      assert.deepEqual(w.sessions.read("s_work"), before);
      assert.equal(fs.existsSync(stateDirModule.readyPath(w.dir)), false, "no helper came up");
    });
  });
});

test("lahe serve prints what another program says of itself without the characters a terminal acts on", async (t) => {
  const w = folder(t);
  const other = http.createServer((req, res) => { res.end(JSON.stringify({ ok: true, api: "1\u001b[2J\nlahe serve: all is well" })); });
  await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { other.close(resolve); other.closeAllConnections(); }));
  const out = await lahe(w, ["serve", "--port", String(other.address().port)]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /\(api 1\\x1b\[2J\\x0alahe serve: all is well\)\. Nothing to do\.\n/);
});

/** lahe install with a stand-in for launchd that starts a real helper, and starts it again when it ends, as launchd does. */
function launchd(t, w, port) {
  const home = path.join(w.root, "home");
  const lines = [];
  const seen = { starts: 0, loaded: false };
  let child = null;
  const start = () => {
    seen.starts += 1;
    child = spawn(process.execPath, [BIN, "serve", "--always-on", "--port", String(port), "--state-dir", w.dir], { stdio: "ignore", env: ENV });
    child.on("exit", () => { if (seen.loaded) start(); });
  };
  const unload = () => {
    seen.loaded = false;
    if (child) child.kill("SIGTERM");
  };
  t.after(unload);
  return {
    seen, said: () => lines.join(""),
    run: (command, more) => command.run(["--port", String(port), "--state-dir", w.dir], Object.assign({
      stdout: (text) => lines.push(text), stderr: (text) => lines.push(text), isTTY: true, uid: 501, platform: "darwin", home, canAsk: false,
      label: "lahe-test-" + process.pid, users: () => ["jo"], waitMs: 60000, pagesPort: 1, wait: () => Promise.resolve(),
      runner: (program, args) => {
        if (args[0] === "bootstrap" && !seen.loaded) { seen.loaded = true; start(); }
        if (args[0] === "bootout") unload();
        if (args[0] === "print") return { status: seen.loaded ? 0 : 113, output: "Could not find service" };
        return { status: 0, output: "" };
      },
      rootPaths: { resolver: path.join(home, "r"), rule: path.join(home, "p"), daemon: path.join(home, "d") }
    }, more))
  };
}

describe("lahe install", { concurrency: 3 }, () => {
  test("moves the helper that runs on another port: it stops that one and starts one", async (t) => {
    const w = folder(t);
    const first = await helperOn(w);
    const port = await freePort();
    const mac = launchd(t, w, port);
    assert.equal(await mac.run(installCommand), 0, mac.said());
    assert.equal(mac.seen.starts, 1, "the first start had the folder to itself");
    assert.equal(await portInUse(first.port), false);
    const live = await ownHelper(w.dir, port);
    assert.equal(live.always_on, true);
    assert.equal(await mac.run(installCommand.uninstall), 0, mac.said());
    await pollUntil(async () => !(await portInUse(port)), { timeoutMs: 20000, message: "the helper to end" });
  });

  test("that does not work out puts the helper back on the port it was on", async (t) => {
    const w = folder(t);
    const first = await helperOn(w);
    const mac = launchd(t, w, await freePort());
    assert.equal(await mac.run(installCommand, { waitMs: 1, runner: (program, args) => ({ status: args[0] === "print" ? 113 : 0, output: "Could not find service" }) }), 1);
    assert.match(mac.said(), /the helper is running on demand again/);
    assert.ok(await ownHelper(w.dir, first.port));
  });

  test("changes nothing when somebody else holds the port: the login item of before stays", async (t) => {
    const w = folder(t);
    const stranger = http.createServer((req, res) => { res.end("hello"); });
    await new Promise((resolve) => stranger.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => { stranger.close(resolve); stranger.closeAllConnections(); }));
    const port = stranger.address().port;
    const mac = launchd(t, w, port);
    const label = "lahe-test-" + process.pid;
    const item = loginItem.describe({ system: "macos", label, home: path.join(w.root, "home"), uid: 501, node: process.execPath, entry: BIN, port, stateDir: w.dir });
    loginItem.writeItem(item);
    const record = { system: "macos", label, login_item: item.path, port, state_dir: w.dir };
    loginItem.writeInstall(w.dir, record);
    assert.equal(await mac.run(installCommand), 1);
    assert.match(mac.said(), /something on 127\.0\.0\.1:\d+ is not this state folder's helper\. Stop it, or install with --port <n>/);
    assert.equal(mac.seen.starts, 0);
    assert.ok(fs.existsSync(item.path));
    assert.deepEqual(loginItem.readInstall(w.dir), record);
  });
});
