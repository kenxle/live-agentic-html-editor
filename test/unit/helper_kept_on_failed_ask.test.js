// read-when: Changing how a lahe command asks the running helper for something, retries it, or stops the helper, or when its tests fail.

// One request that fails never costs everyone the helper.
//
// The helper is shared by every open page and every agent. `lahe review` used
// to ask it once about a new review and, when that one request failed for any
// reason, stop it and start it again. Each stop dropped every open page. These
// tests run the real command against a real helper, through a port that breaks
// the request, and check the helper is the same process afterwards and the
// review works.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn, execFile } = require("node:child_process");

const protocol = require("../../src/shared/protocol.js");
const askHelper = require("../../src/cli/ask_helper.js");
const service = require("../../src/service/index.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const reviewsModule = require("../../src/service/reviews.js");
const stateDirModule = require("../../src/service/state_dir.js");
const { tempRoot, writeFile, raw } = require("../helpers/sites_world.js");
const { onFreePort } = require("../helpers/free_port.js");
const { pollUntil } = require("../helpers/poll.js");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");
const { breakingProxy } = require("../helpers/breaking_proxy.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const PAGE = "<!doctype html><html><head><title>R</title></head><body><p>One paragraph.</p></body></html>\n";
const READ = protocol.route("review.read");
const WRITE = protocol.route("review.write");
const BIND = protocol.route("site.bind");
const HEALTH = protocol.route("health");
const ENV = Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" });

/** A real helper in its own process, its own temp state folder and port. */
async function world(t, serveArgs) {
  const root = tempRoot("lahe-failed-ask-");
  const dir = path.join(root, "state");
  t.after(() => stopTempHelpers(dir));
  const started = await onFreePort(async (port) => {
    spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", dir].concat(serveArgs || []), { detached: true, stdio: "ignore", env: ENV }).unref();
    await pollUntil(() => service.probeHealth("127.0.0.1", port), { timeoutMs: 20000, message: "the helper to answer" });
  });
  const ready = () => JSON.parse(fs.readFileSync(stateDirModule.readyPath(dir), "utf8"));
  const first = ready();
  return {
    dir,
    port: started.port,
    page: writeFile(root, "docs/report.html", PAGE),
    ready,
    log: () => fs.readFileSync(stateDirModule.helperLogPath(dir), "utf8"),
    /** The same process, still serving, and nobody started another. */
    assertSameHelper: async () => {
      assert.equal(ready().pid, first.pid, "service.json names the same helper");
      const live = await service.probeHealth("127.0.0.1", started.port);
      assert.ok(live, "it still answers");
      assert.equal(live.started_at, first.started_at, "and it is the same run");
    }
  };
}

/** `lahe <args>` as a real process, killed after the minute a background caller allows. */
function lahe(w, port, args) {
  const began = Date.now();
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN].concat(args, ["--port", String(port), "--state-dir", w.dir]), { env: ENV, encoding: "utf8", timeout: 60000 },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr, all: stdout + stderr, ms: Date.now() - began }));
  });
}

function onlyReview(w) {
  const ids = fs.readdirSync(stateDirModule.reviewsRoot(w.dir));
  assert.equal(ids.length, 1, "one review was made: " + ids.join(", "));
  return ids[0];
}

function meta(w, id) {
  return JSON.parse(fs.readFileSync(stateDirModule.metaPath(w.dir, id), "utf8"));
}

/** What a page does first: ask the helper for its review, with its token. */
async function readsReview(w, id) {
  const held = meta(w, id);
  const answer = await raw(w.port, {
    path: READ.path + "?review=" + id,
    headers: {
      host: "127.0.0.1:" + w.port,
      [protocol.HEADER.CLIENT]: protocol.CLIENT_LAYER,
      [protocol.HEADER.TOKEN]: held.token,
      [protocol.HEADER.ORIGIN]: held.origins[0]
    }
  });
  return answer.status;
}

/** The address the command printed, opened the way a browser would. */
async function opensPrintedPage(w, out, id) {
  const url = new URL(/open\s+(http\S+)/.exec(out.stdout)[1]);
  const page = await raw(w.ready().pages.port, { path: url.pathname, headers: { host: url.host } });
  assert.equal(page.status, 200, "the printed address opens");
  assert.ok(page.text.includes(id), "and carries this review");
}

function assertNoToken(w, out) {
  fs.readdirSync(stateDirModule.reviewsRoot(w.dir)).forEach((id) => {
    assert.ok(!w.log().includes(meta(w, id).token), "no token in the helper log");
    assert.ok(!out.stderr.includes(meta(w, id).token), "no token in what the command reported");
  });
}

const review = (w, port, extra) => lahe(w, port, ["review", w.page].concat(extra || []));

describe("a failed answer to one request leaves the helper running", { concurrency: 4 }, () => {
  [
    ["a dropped connection", "drop", /ECONNRESET/],
    ["an answer that is lost on the way back", "lose", /ECONNRESET/],
    ["a request that stalls", "stall", /TIMEOUT/],
    ["a 503", 503, /503/]
  ].forEach(([name, how, reason]) => {
    test("lahe review asks again after " + name, async (t) => {
      const w = await world(t);
      const via = await breakingProxy(t, w.port, [Object.assign({}, READ, { how, times: 1 })]);
      const out = await review(w, via.port);
      assert.equal(out.code, 0, out.all);
      await w.assertSameHelper();
      assert.doesNotMatch(out.all, /started again|restarted/);
      const id = onlyReview(w);
      assert.equal(await readsReview(w, id), 200, "the helper answers for the review");
      await opensPrintedPage(w, out, id);
      const line = w.log().split("\n").find((entry) => entry.includes("try 1") && entry.includes(id));
      assert.ok(line, "the helper log records the failed try:\n" + w.log());
      assert.match(line, reason);
      assert.match(line, /lahe review/);
      assertNoToken(w, out);
    });
  });

  test("lahe review finishes when the helper never confirms the review but does give it an address", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, READ, { how: "drop" })]);
    const out = await review(w, via.port);
    assert.equal(out.code, 0, out.all);
    await w.assertSameHelper();
    assert.match(out.stdout, /did not confirm this review \(.*ECONNRESET/, "the output says so, with the reason");
    const id = onlyReview(w);
    assert.equal(await readsReview(w, id), 200);
    await opensPrintedPage(w, out, id);
  });

  test("lahe review fails plainly when the helper answers nothing about the review, well inside a minute", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, READ, { how: "stall" }), Object.assign({}, BIND, { how: "stall" })]);
    agentSessions.createStore({ dir: w.dir }).create({ id: "s_background" });
    const out = await review(w, via.port, ["--session", "s_background"]);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.match(out.stderr, /did not give this page an address.*TIMEOUT.*left running/s);
    assert.ok(out.ms < 45000, "took " + out.ms + " ms");
    assertNoToken(w, out);

    // The review is on disk, and running the command again is all it takes.
    const id = onlyReview(w);
    const again = await review(w, w.port, ["--session", "s_background"]);
    assert.equal(again.code, 0, again.all);
    assert.equal(onlyReview(w), id);
    await opensPrintedPage(w, again, id);
  });

  test("a failed review on its own new session leaves an unanswering helper up, asked to stop once quiet", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, BIND, { how: "drop" })]);
    const out = await review(w, via.port);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.ok(fs.existsSync(stateDirModule.stopWhenQuietPath(w.dir)));
  });

  test("a helper that looked for the review too early is asked again after its next look on disk", async (t) => {
    const w = await world(t);
    const hidden = () => {
      const file = stateDirModule.metaPath(w.dir, onlyReview(w));
      return { file, aside: file + ".aside" };
    };
    const via = await breakingProxy(t, w.port, [Object.assign({}, READ, {
      how: "pass",
      times: 1,
      before: () => { const h = hidden(); fs.renameSync(h.file, h.aside); },
      after: () => { const h = hidden(); fs.renameSync(h.aside, h.file); }
    })]);
    const out = await review(w, via.port);
    assert.equal(out.code, 0, out.all);
    await w.assertSameHelper();
    assert.equal(via.seen(READ.method, READ.path), 2, "asked once more, not again and again inside the helper's own wait");
    assert.ok(out.ms > reviewsModule.RESCAN_INTERVAL_MS);
    assert.match(w.log(), /try 1 failed .*PROTO_UNKNOWN_REVIEW/);
  });

  test("a site.bind whose answer is lost is asked again, and makes one site", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, BIND, { how: "lose", times: 1 })]);
    const out = await review(w, via.port);
    assert.equal(out.code, 0, out.all);
    await w.assertSameHelper();
    await opensPrintedPage(w, out, onlyReview(w));
    assert.equal((w.log().match(/ granted for review /g) || []).length, 1, "one site was made");
  });

  test("lahe add leaves the page alone when the helper never confirms the review, and a second run works", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, READ, { how: 503 })]);
    const out = await lahe(w, via.port, ["add", w.page]);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.match(out.stderr, /did not confirm review r\w+ \(.*503.*left running/s);
    assert.equal(fs.readFileSync(w.page, "utf8"), PAGE, "nothing was written into the page");
    const id = onlyReview(w);

    const again = await lahe(w, w.port, ["add", w.page]);
    assert.equal(again.code, 0, again.all);
    assert.equal(onlyReview(w), id, "the second run uses the same review");
    assert.ok(fs.readFileSync(w.page, "utf8").includes(id));
    await w.assertSameHelper();
  });

  test("writes to a review the helper holds are asked for again, and land once", async (t) => {
    const w = await world(t);
    const first = await lahe(w, w.port, ["add", w.page]);
    assert.equal(first.code, 0, first.all);
    const id = onlyReview(w);
    const via = await breakingProxy(t, w.port, [Object.assign({}, WRITE, { how: "lose", times: 1 })]);
    const out = await lahe(w, via.port, ["add", w.page, "--origin", "http://127.0.0.1:4321"]);
    assert.equal(out.code, 0, out.all);
    await w.assertSameHelper();
    assert.equal(via.seen(WRITE.method, WRITE.path), 2);
    const origins = meta(w, id).origins;
    assert.ok(origins.includes("http://127.0.0.1:4321"));
    assert.equal(new Set(origins).size, origins.length, "no origin is listed twice");
  });

  test("writes the helper never confirms leave its review log alone, and the command fails", async (t) => {
    const w = await world(t);
    assert.equal((await lahe(w, w.port, ["add", w.page])).code, 0);
    const id = onlyReview(w);
    const events = () => fs.readFileSync(stateDirModule.eventsPath(w.dir, id), "utf8");
    const before = events();
    const page = fs.readFileSync(w.page, "utf8");
    const via = await breakingProxy(t, w.port, [Object.assign({}, WRITE, { how: "drop" })]);
    const out = await lahe(w, via.port, ["add", w.page, "--origin", "http://127.0.0.1:4321"]);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.match(out.stderr, /did not confirm the changes to review r\w+ \(.*ECONNRESET.*left running/s);
    assert.equal(events(), before, "the command wrote nothing beside the live helper");
    assert.equal(fs.readFileSync(w.page, "utf8"), page);
    assertNoToken(w, out);
  });

  test("an origin the helper refuses is reported with its reason, and asked for once", async (t) => {
    const w = await world(t);
    assert.equal((await lahe(w, w.port, ["add", w.page])).code, 0);
    const via = await breakingProxy(t, w.port, []);
    const out = await lahe(w, via.port, ["add", w.page, "--origin", "https://staging.example.com"]);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.match(out.stderr, /refused origin "https:\/\/staging\.example\.com"/);
    assert.equal(via.seen(WRITE.method, WRITE.path), 1, "a refusal is an answer, so it is not asked again");

    // What the message says to do instead works.
    assert.match(out.stderr, /--new --origin/);
    const fresh = await lahe(w, w.port, ["add", w.page, "--new", "--origin", "https://staging.example.com"]);
    assert.equal(fresh.code, 0, fresh.all);
    await w.assertSameHelper();
  });

  test("a health check that fails once is not taken for a stopped helper", async (t) => {
    const w = await world(t);
    assert.equal((await lahe(w, w.port, ["add", w.page])).code, 0);
    const via = await breakingProxy(t, w.port, [Object.assign({}, HEALTH, { how: "drop", times: 1 })]);
    const out = await lahe(w, via.port, ["add", w.page, "--origin", "http://127.0.0.1:4321"]);
    assert.equal(out.code, 0, out.all);
    await w.assertSameHelper();
    assert.equal(via.seen(WRITE.method, WRITE.path), 1, "the change went through the helper, not onto disk beside it");
  });

  test("a helper that accepts connections and never answers is not written beside", async (t) => {
    const w = await world(t);
    const via = await breakingProxy(t, w.port, [Object.assign({}, HEALTH, { how: "stall" })]);
    const out = await lahe(w, via.port, ["add", w.page]);
    assert.equal(out.code, 1, out.all);
    await w.assertSameHelper();
    assert.match(out.stderr, /TIMEOUT/);
    assert.equal(fs.existsSync(stateDirModule.reviewsRoot(w.dir)), false, "no review was written");
  });
});

test("the last session close does not stop an always-on helper whose health check failed once", async (t) => {
  const w = await world(t, ["--always-on"]);
  agentSessions.createStore({ dir: w.dir }).create({ id: "s_last" });
  const via = await breakingProxy(t, w.port, [Object.assign({}, HEALTH, { how: "drop", times: 1 })]);
  // `session close` finds the helper through service.json, not --port.
  const file = stateDirModule.readyPath(w.dir);
  const ready = w.ready();
  fs.writeFileSync(file, JSON.stringify(Object.assign({}, ready, { port: via.port })));
  const out = await lahe(w, via.port, ["session", "close", "s_last"]);
  fs.writeFileSync(file, JSON.stringify(ready));
  assert.equal(out.code, 0, out.all);
  await w.assertSameHelper();
  assert.match(out.stdout, /left running: it is always on/);
});

describe("a command that does stop the helper says so in the helper log", () => {
  test("the last session close", async (t) => {
    const w = await world(t);
    const pid = w.ready().pid;
    const out = await review(w, w.port);
    const session = /session\s+(s_\S+)/.exec(out.stdout)[1];
    const closed = await lahe(w, w.port, ["session", "close", session]);
    assert.match(closed.stdout, /shared helper stopped/);
    const line = w.log().split("\n").find((entry) => entry.includes("stopping the helper"));
    assert.ok(line, w.log());
    assert.ok(line.includes("pid " + pid), line);
    assert.match(line, /`lahe session`/);
    assert.ok(line.includes(session), line);
  });

  test("serve --restart", async (t) => {
    const w = await world(t);
    const pid = w.ready().pid;
    const out = await lahe(w, w.port, ["serve", "--restart"]);
    assert.equal(out.code, 0, out.all);
    const line = w.log().split("\n").find((entry) => entry.includes("stopping the helper"));
    assert.ok(line, w.log());
    assert.ok(line.includes("pid " + pid), line);
    assert.match(line, /`lahe serve`.*--restart/);
  });
});

test("a try that starts before the time is up gets its full time to be answered", async (t) => {
  const totalMs = 2000;
  const began = Date.now();
  let tries = 0;
  const server = http.createServer(async (req, res) => {
    tries += 1;
    if (tries === 1) {
      req.socket.resetAndDestroy();
      return;
    }
    // Answered only once the total has passed, as a busy helper would.
    await pollUntil(() => Date.now() > began + totalMs, { timeoutMs: 10000, message: "the total to pass" });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  const answer = await askHelper.ask({ dir: tempRoot("lahe-last-try-"), port: server.address().port, route: "health", about: "health", totalMs });
  assert.equal(answer.ok, true, "the second try was not cut off: " + answer.why);
  assert.equal(tries, 2);
});
