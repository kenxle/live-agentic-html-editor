/*
 * read-when: Changing the order of the helper's start, what it answers before it is ready, or what happens to a request whose caller left.
 */

// The helper listens before it reads its reviews and sites. These tests ask
// while it is still reading, and every answer must be the one a ready helper
// gives: slow is allowed, wrong is not.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const { tempRoot, writeFile, raw } = require("../helpers/sites_world.js");
const { countFsCalls } = require("../helpers/fs_calls.js");
const { pollUntil } = require("../helpers/poll.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const askHelper = require("../../src/cli/ask_helper.js");
const protocol = require("../../src/shared/protocol.js");
const requestDoor = require("../../src/service/request_door.js");
const service = require("../../src/service/index.js");
const record = require("../../src/shared/record.js");
const sitesModule = require("../../src/service/sites.js");

const PAGE = "<!doctype html><html><head><title>p</title></head><body><p>x</p></body></html>";
const path1 = (name) => protocol.route(name).path;

/** A state folder with `count` reviews, each on its own named site, and no helper. */
function builtWorld(count) {
  const root = tempRoot("lahe-starting-");
  const home = path.join(root, "home");
  const state = path.join(root, "state");
  fs.mkdirSync(home);
  fs.mkdirSync(state, { mode: 0o700 });
  const session = agentSessions.createStore({ dir: state }).create({ name: "t" }).id;
  const registry = sitesModule.createSites({ dir: state, home });
  registry.load();
  const sites = {};
  for (let i = 0; i < count; i += 1) {
    const file = writeFile(path.join(home, "d" + i), "a.html", PAGE);
    const id = "r" + String(i).padStart(5, "0");
    fs.mkdirSync(path.join(state, "reviews", id), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(state, "reviews", id, "meta.json"), JSON.stringify({
      id, token: "t" + i, origins: ["http://localhost:3000"], target_path: file, target_paths: [file],
      agent_session_id: session, created_at: "2026-10-01T00:00:00.000Z"
    }));
    sites["s" + i] = { root: path.dirname(file), entry: "a.html", mode: "folder", mounts: {}, linked_files: {}, main_checkout: null, worktree_root: null, created_at: "2026-09-01T00:00:00.000Z" };
  }
  fs.writeFileSync(path.join(state, "sites.json"), JSON.stringify({ version: 1, sites }));
  return { root, home, state, session };
}

/** A port nobody holds now. The helper is told it, so a test can ask before serve() resolves. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

async function starting(t, world, options) {
  const prior = process.env.LAHE_HOME_DIR;
  process.env.LAHE_HOME_DIR = world.home;
  const port = await freePort();
  const pagesPort = await freePort();
  const helper = service.serve(Object.assign({ port, pagesPort, stateDir: world.state, sitesHome: world.home, quiet: true }, options || {}));
  t.after(async () => {
    if (prior === undefined) delete process.env.LAHE_HOME_DIR;
    else process.env.LAHE_HOME_DIR = prior;
    await (await helper).close();
  });
  return { port, pagesPort, helper };
}

/** Ask plain health until something is listening. */
async function firstHealth(port) {
  for (;;) {
    try {
      return await raw(port, { path: path1("health"), headers: { host: "127.0.0.1:" + port } });
    } catch (err) {
      if (err.code !== "ECONNREFUSED") throw err;
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
}

test("health answers while the helper is still reading, and every other answer waits until it is right", async (t) => {
  const world = builtWorld(600);
  const lastHelper = { port: 1, pid: 999999, started_at: "2026-10-01T00:00:00.000Z", reviews: {} };
  fs.writeFileSync(path.join(world.state, "service.json"), JSON.stringify(lastHelper));
  // The window the last helper gave: a second one must be refused.
  fs.writeFileSync(path.join(world.state, "windows.json"), JSON.stringify({
    version: 1,
    sessions: { r00000: { window_id: "first", session_secret: "held", since: new Date().toISOString(), since_ms: Date.now(), last_seen: Date.now() } }
  }));
  const { port, pagesPort, helper } = await starting(t, world);
  let ready = false;
  helper.then(() => { ready = true; });

  const health = await firstHealth(port);
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal(health.json.starting, true, "it says it is starting");
  assert.equal(ready, false, "it answered before it was ready");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(world.state, "service.json"), "utf8")), lastHelper, "service.json still names the last helper");

  const last = "r00599";
  const api = { host: "127.0.0.1:" + port, origin: "http://localhost:3000", "x-lahe-client": "layer", "content-type": "application/json" };
  const asked = await Promise.all([
    raw(port, { path: path1("review.read") + "?review=" + last, headers: Object.assign({ "x-lahe-token": "t599" }, api) }),
    raw(pagesPort, { path: "/a.html", headers: { host: "s599.lahe.localhost:" + pagesPort } }),
    raw(port, { method: "OPTIONS", path: path1("events.append"), headers: api }),
    raw(port, {
      method: "POST", path: path1("window.claim"), headers: Object.assign({ "x-lahe-token": "t0" }, api),
      body: { review: "r00000", window_id: "second", claim_nonce: "n" }
    }),
    raw(port, { path: path1("health") + "?review=" + last, headers: api }),
    service.probeHealth("127.0.0.1", port, { timeoutMs: 60000 }),
    askHelper.findHelper(world.state, port)
  ]);
  const [review, page, preflight, claim, addressed, probed, found] = asked;
  assert.equal(review.status, 200, review.text);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, new RegExp('data-lahe-review="' + last + '"'), "the page has its review");
  assert.equal(preflight.status, 204);
  assert.notEqual(claim.json.granted, true, "no second window: " + claim.text);
  assert.equal(addressed.json.address_known, true, "a page's own health waits for the answer about its review");
  assert.equal(probed.starting, undefined, "a command that will read service.json next waits until it is written");
  assert.equal(found.live.started_at, JSON.parse(fs.readFileSync(path.join(world.state, "service.json"), "utf8")).started_at);
  await helper;
});

test("the longest turn of a start does not grow with the reviews", async (t) => {
  const costs = [];
  for (const count of [200, 1200]) {
    const world = builtWorld(count);
    costs.push(await countFsCalls(async () => {
      const { helper } = await starting(t, world);
      await helper;
    }));
  }
  const [few, many] = costs;
  assert.ok(many.calls > few.calls * 3, "the work was done: " + many.calls + " calls against " + few.calls);
  assert.ok(many.longestTurn <= few.longestTurn * 1.1, many.longestTurn + " calls in one turn, against " + few.longestTurn);
});

test("a start that fails while reading frees its ports", async (t) => {
  const world = builtWorld(1);
  // A folder where the secret goes cannot be read or written as a file.
  fs.mkdirSync(path.join(world.state, "cli-secret"));
  const port = await freePort();
  await assert.rejects(service.serve({ port, pagesPort: 0, stateDir: world.state, sitesHome: world.home, quiet: true }));
  const taker = http.createServer();
  t.after(() => new Promise((resolve) => taker.close(resolve)));
  await new Promise((resolve, reject) => {
    taker.once("error", reject);
    taker.listen(port, "127.0.0.1", resolve);
  });
});

// A wait that never ends is a failure, not a stuck run.
const until = (what) => pollUntil(what, { timeoutMs: 60000 });

/** One item.ready event on `review`, the way a page posts it as its tab closes. */
function lastWords(review) {
  const item = record.newItem({
    id: "itm_last", kind: record.KIND.COMMENT, state: record.STATE.READY, note: "one more thing",
    page_origin: "http://localhost:3000", page_path: "/", page_title: "p", page_seq: 1
  });
  return protocol.newEvent({
    event: protocol.EVENT.ITEM_READY, event_id: "ev_last", review, item: item.id, rev: item.rev,
    page_path: "/", page_title: "p", page_seq: 1, payload: { draft: false, record: item }
  });
}

/** Another process sends each request and leaves, all while this one is stalled in one call. */
function askAndLeave(requests) {
  const { spawnSync } = require("node:child_process");
  const asked = spawnSync(process.execPath, ["-e", `
    const http = require("node:http");
    const requests = JSON.parse(process.argv[1]);
    let left = requests.length;
    requests.forEach((one) => {
      const req = http.request(Object.assign({ host: "127.0.0.1", agent: false }, one));
      req.on("error", () => {});
      // The request, then the goodbye after its last byte.
      req.on("finish", () => req.socket.end(() => { left -= 1; if (!left) process.exit(0); }));
      req.end(one.body);
    });
  `, JSON.stringify(requests)], { timeout: 60000 });
  assert.equal(asked.status, 0, String(asked.stderr));
}

const fromPage = (port, i) => ({
  host: "127.0.0.1:" + port, origin: "http://localhost:3000", "x-lahe-client": "layer", "x-lahe-token": "t" + i, "content-type": "application/json"
});

test("a post whose page closed before its turn is saved, and a read is not done", async (t) => {
  const { port, helper } = await starting(t, builtWorld(2));
  const { log, reviews } = await helper;
  askAndLeave([
    { port, path: path1("replies.poll") + "?since=0&review=r00001", headers: fromPage(port, 1) },
    { port, path: path1("events.append"), method: "POST", headers: fromPage(port, 0), body: JSON.stringify({ review: "r00000", events: [lastWords("r00000")] }) }
  ]);
  await until(() => log.read("r00000").length > 0);
  assert.equal(log.read("r00000")[0].event_id, "ev_last");
  assert.equal(reviews.lastSeenAt("r00001"), null, "the read whose page left was dropped");
});

test("a post whose page closed while the helper was starting is saved once it is ready", async (t) => {
  const { port, helper } = await starting(t, builtWorld(600));
  let ready = false;
  helper.then(() => { ready = true; });
  await firstHealth(port);
  askAndLeave([{ port, path: path1("events.append"), method: "POST", headers: fromPage(port, 0), body: JSON.stringify({ review: "r00000", events: [lastWords("r00000")] }) }]);
  assert.equal(ready, false, "it was posted during the start");
  const { log } = await helper;
  await until(() => log.read("r00000").length > 0);
});

/** A server behind a door, with a list of what was handled. */
async function doorServer(t) {
  const handled = [];
  const door = requestDoor.createDoor({ whileStarting: () => false });
  const arrived = [];
  const server = http.createServer((req, res) => {
    arrived.push(req.url);
    door.admit(req, res, () => {
      handled.push(req.url);
      res.end("ok");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return { door, handled, arrived, server, port: server.address().port };
}

test("a read whose caller left while it waited is not done, and the rest go in order", async (t) => {
  const { door, handled, arrived, port } = await doorServer(t);
  const left = http.get({ host: "127.0.0.1", port, path: "/left", agent: false });
  left.on("error", () => {});
  await until(() => arrived.length === 1);
  const stayed = [raw(port, { path: "/one", headers: { host: "x" } })];
  await until(() => arrived.length === 2);
  stayed.push(raw(port, { path: "/two", headers: { host: "x" } }));
  await until(() => arrived.length === 3);
  const closed = new Promise((resolve) => left.on("close", resolve));
  left.destroy();
  await closed;
  // A round trip on a new connection: the goodbye before it has been read.
  stayed.push(raw(port, { path: "/three", headers: { host: "x" } }));
  await until(() => arrived.length === 4);
  door.open();
  assert.deepEqual((await Promise.all(stayed)).map((res) => res.text), ["ok", "ok", "ok"]);
  assert.deepEqual(handled, ["/one", "/two", "/three"]);
  assert.equal(door.dropped(), 1);
});

test("callers who gave up during a stall cost nothing when it ends", async (t) => {
  const { door, handled, port } = await doorServer(t);
  door.open();
  // What the menu bar does when the helper does not answer.
  askAndLeave(Array.from({ length: 9 }, (_, i) => ({ port, path: "/gone" + i })));
  const res = await raw(port, { path: "/live", headers: { host: "x" } });
  assert.equal(res.text, "ok");
  await until(() => handled.length + door.dropped() === 10);
  assert.deepEqual(handled, ["/live"]);
});
