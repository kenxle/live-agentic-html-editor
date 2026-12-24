/*
 * read-when: Changing what the helper does between being told to stop and being gone, or when a stop loses a comment or never ends.
 */

// A stop stores the posts that wait, writes the last beats of the windows, and
// ends. A second signal ends it at once.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

const protocol = Object.assign({}, require("../../src/contract/routes.ts"), require("../../src/contract/events.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const service = require("../../src/server/main.ts");
const { pollUntil } = require("../helpers/poll.js");
const { freePort, portInUse } = require("../helpers/free_port.js");
const { raw, tempRoot } = require("../helpers/sites_world.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const PRELOAD = path.join(__dirname, "..", "helpers", "cli_preload.js");
const ORIGIN = "http://localhost:3000";
const REVIEW = "r_stop";

function headers(port, token) {
  return { host: "127.0.0.1:" + port, origin: ORIGIN, "x-lahe-client": "layer", "x-lahe-token": token, "content-type": "application/json" };
}

function comment(id) {
  const item = record.newItem({
    id: "itm_" + id, kind: record.KIND.COMMENT, state: record.STATE.READY, note: "words " + id,
    page_origin: ORIGIN, page_path: "/", page_title: "p", page_seq: 1
  });
  return protocol.newEvent({
    event: protocol.EVENT.ITEM_READY, event_id: "ev_" + id, review: REVIEW, item: item.id, rev: item.rev,
    page_path: "/", page_title: "p", page_seq: 1, payload: { draft: false, record: item }
  });
}

/** `lahe serve` as a program, ready, with one review. */
async function serving(t, env) {
  const dir = path.join(tempRoot("lahe-stop-"), "state");
  const port = await freePort();
  const child = spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", dir, "--review", REVIEW, "--origin", ORIGIN], {
    env: Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" }, env || {}), stdio: ["ignore", "pipe", "pipe"]
  });
  const run = { child, dir, port, out: "", ended: new Promise((resolve) => child.on("exit", (code, signal) => resolve(signal || code))) };
  t.after(async () => {
    child.kill("SIGKILL");
    await run.ended;
  });
  child.stdout.on("data", (chunk) => { run.out += chunk; });
  await pollUntil(() => /lahe serve listening/.test(run.out), { timeoutMs: 30000, message: "lahe serve to be ready" });
  run.token = JSON.parse(fs.readFileSync(path.join(dir, "service.json"), "utf8")).reviews[REVIEW].token;
  return run;
}

describe("a helper that is told to stop", { concurrency: 3 }, () => {
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    test(signal + " ends it with 0, and the last beat of the window is on the disk", async (t) => {
      const run = await serving(t);
      const table = () => JSON.parse(fs.readFileSync(path.join(run.dir, "windows.json"), "utf8")).sessions[REVIEW];
      const beat = (secret) => raw(run.port, {
        method: "POST", path: protocol.route("window.claim").path, headers: headers(run.port, run.token),
        body: { review: REVIEW, window_id: "w", session_secret: secret }
      });
      const secret = (await beat()).json.session_secret;
      await beat(secret);
      const written = table().last_seen;
      // A beat like the one before it waits up to five seconds for its write.
      await pollUntil(() => Date.now() > written, { message: "the clock to move on" });
      const said = Date.now();
      assert.equal((await beat(secret)).json.granted, true);
      run.child.kill(signal);
      assert.equal(await run.ended, 0);
      assert.ok(table().last_seen >= said, "the beat that waited was written");
      assert.equal(await portInUse(run.port), false);
    });
  }

  for (const [first, second, code] of [["SIGTERM", "SIGTERM", 143], ["SIGHUP", "SIGINT", 130]]) {
    test("a stop that hangs after " + first + " is ended at once by " + second, async (t) => {
      const run = await serving(t, { NODE_OPTIONS: "--require " + PRELOAD, LAHE_TEST_ENDLESS_STOP: "1" });
      // Answered once: from here on a signal is the command's, not the system's.
      await service.probeHealth("127.0.0.1", run.port);
      run.child.kill(first);
      await pollUntil(() => run.out.includes("closing"), { message: "the stop to begin" });
      // A terminal that closes says this more than once by itself.
      run.child.kill("SIGHUP");
      const still = await raw(run.port, { path: protocol.route("health").path, headers: { host: "127.0.0.1:" + run.port } }).then((one) => one.status, (error) => error.code);
      assert.ok(still === 200 || still === "ECONNRESET", "the process is there: " + still);
      assert.equal(run.child.exitCode, null);
      run.child.kill(second);
      assert.equal(await run.ended, code);
    });
  }
});

/** All posts in one write on one connection, so the helper has every one of them in the same turn. */
function postAtOnce(t, helper, posts) {
  const token = helper.reviews.get(REVIEW).token;
  const sent = posts.map(([route, fields]) => {
    const body = JSON.stringify(Object.assign({ review: REVIEW }, fields));
    const head = Object.entries(Object.assign(headers(helper.port, token), { "content-length": String(Buffer.byteLength(body)) }));
    return "POST " + protocol.route(route).path + " HTTP/1.1\r\n" + head.map(([name, value]) => name + ": " + value + "\r\n").join("") + "\r\n" + body;
  }).join("");
  const socket = net.connect(helper.port, "127.0.0.1", () => socket.write(sent));
  socket.on("error", () => {});
  t.after(() => socket.destroy());
}

const COMMENTS = Array.from({ length: 30 }, (_, i) => ["events.append", { events: [comment(String(i))] }]);

test("a post that waits its turn when the stop begins is stored before the stop is over", async (t) => {
  const dir = path.join(tempRoot("lahe-stop-"), "state");
  const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, quiet: true, reviews: [REVIEW], origins: [ORIGIN] });
  t.after(() => helper.close());
  let stopped = null;
  let waiting = 0;
  // The first post is handled: the others stand behind it, one a turn.
  t.mock.method(helper.reviews, "touch", () => {
    if (stopped !== null) return null;
    waiting = helper.bodiesBegun();
    stopped = helper.close();
    return null;
  });
  postAtOnce(t, helper, COMMENTS);
  await pollUntil(() => stopped !== null, { message: "the first post to be handled" });
  await stopped;
  const stored = helper.log.read(REVIEW).filter((one) => one.event === protocol.EVENT.ITEM_READY).length;
  assert.equal(waiting, 30, "every post was at the door when the stop began");
  assert.equal(stored, 30);
  assert.equal(helper.close(), stopped, "one stop, however often it is asked for");
});

test("while posts wait in a stop, they are answered as before: the held reviews are let go afterwards", async (t) => {
  const dir = path.join(tempRoot("lahe-stop-"), "state");
  const reviewFiles = require("../../src/server/store/review-files.ts");
  const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, quiet: true, reviews: [REVIEW], origins: [ORIGIN] });
  t.after(() => helper.close());
  const held = [];
  let stopped = null;
  t.mock.method(helper.reviews, "touch", () => {
    if (stopped === null) stopped = helper.close();
    held.push(reviewFiles.isHeld(dir));
    return null;
  });
  postAtOnce(t, helper, COMMENTS);
  await pollUntil(() => stopped !== null, { message: "the first post to be handled" });
  await stopped;
  assert.equal(held.length, 30);
  assert.ok(held.every(Boolean));
  assert.equal(reviewFiles.isHeld(dir), false);
});

test("a beat that waits its turn when the stop begins is in the window table afterwards", async (t) => {
  const dir = path.join(tempRoot("lahe-stop-"), "state");
  const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, quiet: true, reviews: [REVIEW], origins: [ORIGIN] });
  t.after(() => helper.close());
  const secret = helper.reviews.claimWindow(REVIEW, { window_id: "w" }).session_secret;
  helper.reviews.claimWindow(REVIEW, { window_id: "w", session_secret: secret });
  let stopped = null;
  t.mock.method(helper.reviews, "touch", () => {
    if (stopped === null) stopped = helper.close();
    return null;
  });
  postAtOnce(t, helper, [COMMENTS[0], ["window.claim", { window_id: "moved", session_secret: secret }]]);
  await pollUntil(() => stopped !== null, { message: "the first post to be handled" });
  await stopped;
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "windows.json"), "utf8")).sessions[REVIEW].window_id, "moved");
});

test("a wish to stop when quiet stops a helper started on demand, and never one that always runs", async (t) => {
  for (const alwaysOn of [false, true]) {
    const dir = path.join(tempRoot("lahe-stop-"), "state");
    const reasons = [];
    const helper = await service.serve({
      port: 0, pagesPort: 0, stateDir: dir, quiet: true, alwaysOn, selfStopGraceMs: 0, onSelfStop: (reason) => reasons.push(reason)
    });
    t.after(() => helper.close());
    fs.writeFileSync(path.join(dir, "stop-when-quiet.json"), JSON.stringify({ asked_at: new Date().toISOString() }));
    assert.equal(helper.checkSelfStop(), alwaysOn ? null : "quiet");
    if (alwaysOn) continue;
    await pollUntil(() => reasons.length > 0, { message: "the helper to say that it stopped" });
    assert.equal(await portInUse(helper.port), false, "it says so once its ports are closed");
  }
});
