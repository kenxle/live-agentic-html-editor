/*
 * read-when: Changing what happens when two helpers are started on one state folder, or when a start is refused though no other helper runs.
 */

// Two helpers on one state folder write the same files, and service.json names
// the one that started last. So a second one refuses, on any port. It refuses
// only what it can prove: whoever cannot be asked, or is on the way out, never
// keeps a helper from starting. Real processes, because a helper inside the
// test's own process has the test's process number.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const service = require("../../src/service/index.js");
const { freePort, portInUse } = require("../helpers/free_port.js");
const { pollUntil } = require("../helpers/poll.js");
const { tempRoot } = require("../helpers/sites_world.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const HANG_MS = 60000;

function world(t) {
  const dir = path.join(tempRoot("lahe-second-"), "state");
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const gone = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      await gone;
    }
  });
  const file = path.join(dir, "service.json");

  /** `lahe serve` on this folder: its end, and whether it became ready first. */
  function serve(port, extra) {
    const child = spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", dir].concat(extra || []), {
      env: Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" }), stdio: ["ignore", "pipe", "pipe"]
    });
    children.push(child);
    const run = { child, port, out: "", err: "" };
    child.stdout.on("data", (chunk) => { run.out += chunk; });
    child.stderr.on("data", (chunk) => { run.err += chunk; });
    run.ended = new Promise((resolve) => child.on("close", (code, signal) => resolve(signal || code)));
    // Serving, or gone.
    run.settled = Promise.race([
      run.ended.then(() => "ended"),
      pollUntil(() => /lahe serve listening/.test(run.out), { timeoutMs: HANG_MS, message: "lahe serve to be ready or to end" }).then(() => "serving")
    ]);
    return run;
  }

  return { dir, serve, ready: () => JSON.parse(fs.readFileSync(file, "utf8")), text: () => fs.readFileSync(file, "utf8") };
}

describe("a second helper on one state folder", { concurrency: 3 }, () => {
  test("is refused on another port, with the first one's port, and touches nothing", async (t) => {
    const w = world(t);
    const first = w.serve(await freePort());
    assert.equal(await first.settled, "serving", first.err);
    const before = { ready: w.text(), files: fs.readdirSync(w.dir).sort(), log: fs.readFileSync(path.join(w.dir, "helper.log"), "utf8") };
    const second = w.serve(await freePort());
    assert.equal(await second.ended, 1);
    assert.equal(second.err, "lahe serve: the helper for this state folder is already running on port " + first.port +
      ", so a second one was not started: two would write the same files\n");
    assert.equal(await portInUse(second.port), false);
    assert.deepEqual({ ready: w.text(), files: fs.readdirSync(w.dir).sort(), log: fs.readFileSync(path.join(w.dir, "helper.log"), "utf8") }, before);
    assert.equal((await service.probeHealth("127.0.0.1", first.port)).started_at, w.ready().started_at);
  });

  test("starts on a copy of the folder while the first one runs", async (t) => {
    const w = world(t);
    const first = w.serve(await freePort());
    await first.settled;
    const copy = path.join(tempRoot("lahe-second-"), "copy");
    fs.cpSync(w.dir, copy, { recursive: true, preserveTimestamps: true });
    // The last --state-dir wins.
    const second = w.serve(await freePort(), ["--state-dir", copy]);
    assert.equal(await second.settled, "serving", second.err);
    assert.equal(w.ready().pid, first.child.pid);
  });

  test("starts after the first one crashed, and takes the file over", async (t) => {
    const w = world(t);
    const first = w.serve(await freePort());
    await first.settled;
    first.child.kill("SIGKILL");
    await first.ended;
    const second = w.serve(await freePort(), ["--always-on"]);
    assert.equal(await second.settled, "serving", second.err);
    assert.equal(w.ready().pid, second.child.pid);
  });

  test("starts beside one that gives no answer: nobody can say whether that one will ever answer again", async (t) => {
    const w = world(t);
    const first = w.serve(await freePort());
    await first.settled;
    first.child.kill("SIGSTOP");
    const second = w.serve(await freePort());
    assert.equal(await second.settled, "serving", second.err);
  });

  test("starts, as a login item does, in the moment the first one is told to stop", async (t) => {
    const w = world(t);
    let last = w.serve(await freePort());
    assert.equal(await last.settled, "serving", last.err);
    for (let i = 0; i < 4; i += 1) {
      const next = w.serve(await freePort(), ["--always-on"]);
      // The new one's Node is still loading, so this is before it can ask.
      last.child.kill("SIGTERM");
      assert.equal(await next.settled, "serving", "round " + i + ": " + next.err);
      assert.equal(await last.ended, 0);
      last = next;
    }
    assert.equal(w.ready().pid, last.child.pid);
  });

  test("two started in the same instant on one port: one serves, and the other says it is there", async (t) => {
    const w = world(t);
    const port = await freePort();
    const both = [w.serve(port), w.serve(port)];
    const how = await Promise.all(both.map((one) => one.settled));
    assert.deepEqual(how.slice().sort(), ["ended", "serving"]);
    const loser = both[how.indexOf("ended")];
    assert.equal(await loser.ended, 0, loser.err);
    assert.match(loser.out, /a helper is already answering on 127\.0\.0\.1:/);
    assert.equal(w.ready().pid, both[how.indexOf("serving")].child.pid);
  });

  test("two started in the same instant on two ports: at least one serves", async (t) => {
    const w = world(t);
    const both = [w.serve(await freePort()), w.serve(await freePort())];
    const how = await Promise.all(both.map((one) => one.settled));
    assert.ok(how.includes("serving"), both.map((one) => one.err).join());
    assert.ok(both.some((one) => one.child.pid === w.ready().pid && one.child.exitCode === null));
  });
});
