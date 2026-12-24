/*
 * read-when: Changing what a lahe command does when the helper is there and does not answer, or the limits on a command's requests.
 */

// A computer at a load of 50 to 90 leaves the helper without a turn for many
// seconds. Every command once waited for it without a limit, so an agent that
// ran one waited for ever. A real helper is held still here with SIGSTOP, which
// is what such a computer looks like from the command's side: the port takes the
// connection, and nothing answers.
//
// Whatever the command does, the helper is the same process afterwards, nobody
// started a second one, and nothing was written beside it. The exceptions are
// install and uninstall when a login item runs the helper: they are how a person
// gets rid of a helper that is stuck.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");

const protocol = Object.assign({}, require("../../src/contract/routes.ts"), require("../../src/contract/events.ts"), require("../../src/contract/script-tag.ts"), require("../../src/contract/agent-commands.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const askHelper = Object.assign({}, require("../../src/cli/server/ask-server.ts"), require("../../src/cli/server/find-server.ts"));
const catalogRequests = Object.assign({}, require("../../src/server/library/requests.ts"), require("../../src/server/library/attach.ts"));
const installCommand = Object.assign({}, require("../../src/cli/commands/install.ts"), require("../../src/cli/install/install-parts.ts"));
const logModule = require("../../src/server/store/event-log.ts");
const loginItem = Object.assign({}, require("../../src/server/system/login-item.ts"), require("../../src/server/system/install-record.ts"));
const reviewsModule = require("../../src/server/store/reviews.ts");
const service = require("../../src/server/main.ts");
const stateDirModule = require("../../src/server/store/state-dir.ts");
const status = require("../../src/cli/commands/status.ts");
const { breakingProxy } = require("../helpers/breaking_proxy.js");
const { onFreePort } = require("../helpers/free_port.js");
const { pollUntil } = require("../helpers/poll.js");
const { tempRoot, writeFile } = require("../helpers/sites_world.js");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const PRELOAD = path.join(__dirname, "..", "helpers", "cli_preload.js");
const PAGE = "<!doctype html><html><head><title>R</title></head><body><p>One paragraph.</p></body></html>\n";
const EXIT = protocol.CLI_EXIT;
const QUICK = { tryMs: 400, totalMs: 1200 };
// A command still running after this waits for ever.
const HANG_MS = 25000;
const SILENT = /the helper on 127\.0\.0\.1:\d+ is there and did not answer \(.*TIMEOUT\)/;
const RUN_AGAIN = new RegExp(SILENT.source + "\\. It was left running, so run the same command again");

let events = 0;

function comment(dir, review, note) {
  const item = record.newItem({
    kind: record.KIND.COMMENT, state: record.STATE.READY, note, page_origin: "null", page_path: "report.html", page_seq: 1
  });
  events += 1;
  logModule.createEventLog({ dir }).append(review, [protocol.newEvent({
    event: protocol.EVENT.ITEM_READY, event_id: "ev_silent_" + events, review, item: item.id, rev: item.rev,
    page_path: "report.html", page_seq: 1, payload: { draft: false, record: item }
  })]);
  return item.id;
}

/**
 * A real helper on its own state folder. `s_work` owns r_work with one open
 * comment, and `s_calm` owns r_calm with none.
 */
async function world(t) {
  const root = tempRoot("lahe-silent-");
  const dir = path.join(root, "state");
  const page = writeFile(root, "docs/report.html", PAGE);
  const sessions = agentSessions.createStore({ dir });
  const reviews = reviewsModule.createReviews({ dir, log: logModule.createEventLog({ dir }) });
  ["work", "calm"].forEach((name) => {
    sessions.create({ id: "s_" + name });
    reviews.create({ id: "r_" + name, origins: ["null"], agent_session_id: "s_" + name, target_path: name === "work" ? page : path.join(root, "gone.html") });
  });
  const item = comment(dir, "r_work", "please look");
  let pid = null;
  t.after(async () => {
    if (pid) { try { process.kill(pid, "SIGCONT"); } catch (err) { /* gone */ } }
    await stopTempHelpers(dir);
  });
  const started = await onFreePort(async (port) => {
    spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", dir], {
      detached: true, stdio: "ignore", env: Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" })
    }).unref();
    await pollUntil(() => service.probeHealth("127.0.0.1", port), { timeoutMs: 20000, message: "the helper to answer" });
  });
  const ready = JSON.parse(fs.readFileSync(stateDirModule.readyPath(dir), "utf8"));
  pid = ready.pid;
  const children = [];
  t.after(() => children.forEach((child) => child.kill("SIGKILL")));

  /** `lahe <args>` on this state folder, as a process of its own. */
  function start(args, limits) {
    const { tryMs, totalMs } = Object.assign({}, QUICK, limits);
    const child = spawn(process.execPath, [BIN].concat(args, ["--state-dir", dir]), {
      env: Object.assign({}, process.env, {
        LAHE_PAGES_PORT: "0", NODE_OPTIONS: "--require " + PRELOAD, LAHE_TEST_ASK_LIMITS: tryMs + "," + totalMs,
        CODEX_THREAD_ID: "", CODEX_SESSION_ID: ""
      }),
      stdio: ["ignore", "pipe", "pipe"],
      timeout: HANG_MS,
      killSignal: "SIGKILL"
    });
    children.push(child);
    const run = { child, stdout: "", stderr: "" };
    child.stdout.on("data", (chunk) => { run.stdout += chunk; });
    child.stderr.on("data", (chunk) => { run.stderr += chunk; });
    run.ended = new Promise((resolve) => child.on("close", (code, signal) => {
      resolve({ code, signal, stdout: run.stdout, stderr: run.stderr, all: run.stdout + run.stderr });
    }));
    return run;
  }

  return {
    root, dir, page, port: started.port, item, sessions,
    start,
    lahe: (args) => start(args).ended,
    hold: () => process.kill(pid, "SIGSTOP"),
    letGo: () => process.kill(pid, "SIGCONT"),
    log: () => fs.readFileSync(stateDirModule.helperLogPath(dir), "utf8"),
    ids: () => fs.readdirSync(stateDirModule.reviewsRoot(dir)).sort(),
    meta: (id) => JSON.parse(fs.readFileSync(stateDirModule.metaPath(dir, id), "utf8")),
    /** The same process, let go and answering, and no second one on record. */
    assertLeftAlone: async () => {
      process.kill(pid, "SIGCONT");
      const live = await pollUntil(() => service.probeHealth("127.0.0.1", started.port), { timeoutMs: 20000, message: "the helper to answer again" });
      assert.equal(live.started_at, ready.started_at, "the same run of the helper");
      assert.equal(JSON.parse(fs.readFileSync(stateDirModule.readyPath(dir), "utf8")).pid, pid, "and nobody took its place");
    }
  };
}

function assertDone(out, code) {
  assert.equal(out.signal, null, "it ended by itself, and was not killed at the limit\n" + out.all);
  assert.equal(out.code, code, out.all);
}

test("one try has 4 seconds, all tries together 12, a helper that says it is starting two minutes, and one that has to identify itself 20 seconds", () => {
  assert.deepEqual(askHelper.LIMITS, { tryMs: 4000, totalMs: 12000, startingMs: 120000, identifyMs: 20000 });
});

describe("a command that only reads reads the disk, and says the helper did not answer", { concurrency: 3 }, () => {
  test("lahe status", async (t) => {
    const w = await world(t);
    w.hold();
    const out = await w.lahe(["status"]);
    assertDone(out, EXIT.OK);
    assert.match(out.stdout, new RegExp(w.item + ".*please look"));
    assert.match(out.stderr, SILENT);
    assert.match(out.stderr, /read from the disk/);
    assert.match(out.stdout, /page last seen unknown \(the helper did not answer just now\)/);
    assert.doesNotMatch(out.all, /no helper is running|taken by another program/, "nothing false is said of a helper that is there");
    assert.equal(out.stderr.match(/did not answer/g).length, 1, "said once, however many reviews there are");
    await w.assertLeftAlone();
  });

  test("the drain, with work and without", async (t) => {
    const w = await world(t);
    w.hold();
    const [work, calm] = await Promise.all(["s_work", "s_calm"].map((id) => w.lahe(["status", "--session", id, "--json", "--quiet"])));
    assertDone(work, EXIT.OK);
    assert.equal(JSON.parse(work.stdout.split("\n")[0]).id, w.item);
    assert.match(work.stderr, SILENT);
    assertDone(calm, EXIT.OK);
    assert.equal(calm.stdout, "", "nothing waits, so nothing is printed where an agent reads work");
    assert.match(calm.stderr, SILENT);
    await w.assertLeftAlone();
  });

  test("lahe session list, which asks the helper nothing", async (t) => {
    const w = await world(t);
    w.hold();
    const out = await w.lahe(["session", "list"]);
    assertDone(out, EXIT.OK);
    assert.match(out.stdout, /s_work .*unanswered 1/);
    assert.equal(out.stderr, "");
  });

  test("a monitor wakes on work it finds on the disk", async (t) => {
    const w = await world(t);
    w.hold();
    const out = await w.lahe(["monitor", "--session", "s_work"]);
    assertDone(out, EXIT.OK);
    assert.match(out.stdout, /^LAHE ACTION REQUIRED: 1 item waiting\. Do not end this turn\./);
    await w.assertLeftAlone();
  });

  test("a monitor with nothing to tell says once that the helper is silent, keeps looking, and wakes when work comes", async (t) => {
    const w = await world(t);
    w.hold();
    const run = w.start(["monitor", "--session", "s_calm", "--interval", "1"]);
    const beats = new Set();
    await pollUntil(() => {
      const beat = w.sessions.readMonitor("s_calm");
      if (beat) beats.add(beat.at);
      return beats.size >= 4 || run.child.exitCode !== null;
    }, { timeoutMs: HANG_MS, message: "three looks at a silent helper" });
    assert.equal(run.child.exitCode, null, "it is still watching\n" + run.stderr);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr.match(/did not answer/g).length, 1, run.stderr);
    comment(w.dir, "r_calm", "a new one");
    const out = await run.ended;
    assertDone(out, EXIT.OK);
    assert.match(out.stdout, /1 item waiting/);
    await w.assertLeftAlone();
  });
});

describe("a command that needs the helper stops, changes nothing, and says to run it again", { concurrency: 3 }, () => {
  test("lahe session takeover and reopen", async (t) => {
    const w = await world(t);
    w.sessions.close("s_calm");
    const before = ["s_work", "s_calm"].map((id) => w.sessions.read(id));
    w.hold();
    const outs = await Promise.all([w.lahe(["session", "takeover", "s_work"]), w.lahe(["session", "reopen", "s_calm"])]);
    outs.forEach((out) => {
      assertDone(out, 1);
      assert.match(out.stderr, new RegExp("^lahe session: " + RUN_AGAIN.source));
      assert.equal(out.stdout, "");
    });
    assert.deepEqual(["s_work", "s_calm"].map((id) => w.sessions.read(id)), before, "no session changed hands or opened");
    await w.assertLeftAlone();
    const again = await w.lahe(["session", "takeover", "s_work"]);
    assertDone(again, EXIT.OK);
    assert.match(again.stdout, /agent session s_work taken over explicitly/);
    assert.match(again.stdout, /handoff {3}1 /);
  });

  test("lahe session close of the last session closes it, and leaves the helper to stop itself", async (t) => {
    const w = await world(t);
    w.sessions.close("s_calm");
    w.hold();
    const out = await w.lahe(["session", "close", "s_work"]);
    assertDone(out, EXIT.OK);
    assert.match(out.stdout, /agent session s_work closed; .*left running: it did not answer/);
    assert.ok(fs.existsSync(stateDirModule.stopWhenQuietPath(w.dir)));
    await w.assertLeftAlone();
  });

  test("lahe library, with a session and without", async (t) => {
    const w = await world(t);
    w.hold();
    const outs = await Promise.all([[], ["--session", "s_work"]].map((more) => w.lahe(["library", "--port", String(w.port)].concat(more))));
    outs.forEach((out) => {
      assertDone(out, EXIT.HELPER_UNREACHABLE);
      assert.match(out.stderr, new RegExp("^lahe library: " + RUN_AGAIN.source));
      assert.equal(out.stdout, "", "no address, and no session handed out");
    });
    assert.deepEqual(w.sessions.openSessions().map((one) => one.id).sort(), ["s_calm", "s_work"], "the session it made is closed again");
    assert.equal(fs.existsSync(path.join(w.dir, "catalog-attach.json")), false);
    await w.assertLeftAlone();
  });

  test("lahe serve and lahe serve --restart", async (t) => {
    const w = await world(t);
    w.hold();
    const outs = await Promise.all([[], ["--restart"]].map((more) => w.lahe(["serve", "--port", String(w.port)].concat(more))));
    outs.forEach((out) => {
      assertDone(out, 1);
      assert.match(out.stderr, new RegExp("^lahe serve: " + RUN_AGAIN.source));
    });
    await w.assertLeftAlone();
  });

  test("lahe review retire", async (t) => {
    const w = await world(t);
    w.hold();
    const out = await w.lahe(["review", "retire", "r_work", "--session", "s_work"]);
    assertDone(out, EXIT.HELPER_UNREACHABLE);
    assert.match(out.stderr, new RegExp("^lahe review retire: " + RUN_AGAIN.source));
    await w.assertLeftAlone();
    assert.equal(w.meta("r_work").retired_at, undefined, "the helper did not carry it out later either");
  });

  test("lahe review, add and write of a new page, and lahe review of another session's page", async (t) => {
    const w = await world(t);
    const fresh = writeFile(w.root, "docs/new.html", PAGE);
    w.hold();
    const port = ["--port", String(w.port)];
    const outs = await Promise.all([
      w.lahe(["review", fresh].concat(port)),
      w.lahe(["add", fresh].concat(port)),
      w.lahe(["write", path.join(w.root, "docs", "notes.md")].concat(port)),
      w.lahe(["review", w.page].concat(port))
    ]);
    outs.forEach((out) => {
      assertDone(out, 1);
      assert.match(out.stderr, /did not answer \(.*TIMEOUT\).*left running.*run the same command again/s);
    });
    assert.deepEqual(w.ids(), ["r_calm", "r_work"], "no review was written beside the helper");
    assert.equal(fs.readFileSync(fresh, "utf8"), PAGE);
    await w.assertLeftAlone();
  });

  test("lahe library serve", async (t) => {
    const w = await world(t);
    const queue = catalogRequests.createQueue({ dir: w.dir });
    // A request expires when its agent is not attached, or nobody listens.
    catalogRequests.writeAttach(w.dir, "s_calm", Date.now());
    w.sessions.touchActivity("s_calm");
    const legacy = reviewsModule.createReviews({ dir: w.dir, log: logModule.createEventLog({ dir: w.dir }) })
      .create({ id: "r_legacy", origins: ["null"], target_path: path.join(w.root, "docs", "old.html") });
    writeFile(w.root, "docs/old.html", PAGE.replace("</body>", protocol.scriptTag({
      src: "http://127.0.0.1:" + w.port + "/lahe-layer.js", review: legacy.id, token: legacy.token, helper: "http://127.0.0.1:" + w.port
    }) + "</body>"));
    const asked = queue.append({ action: catalogRequests.ACTION.PICKUP, review: legacy.id, session: agentSessions.LEGACY_ID, for: "s_calm" }, Date.now());
    w.hold();
    const out = await w.lahe(["library", "serve", asked.request.id, "--session", "s_calm", "--port", String(w.port)]);
    assertDone(out, 1);
    assert.match(out.stderr, /did not answer \(.*TIMEOUT\).*run the same command again/s);
    assert.equal(w.meta("r_legacy").agent_session_id, agentSessions.LEGACY_ID, "the pick-up was not taken");
    await w.assertLeftAlone();
  });

  test("lahe install, with no login item that could stop the helper", async (t) => {
    const w = await world(t);
    const i = installOn(t, w);
    w.hold();
    assert.equal(await i.run(installCommand), 1, i.said());
    assert.match(i.said(), new RegExp("^lahe install: " + RUN_AGAIN.source));
    assert.deepEqual(i.commands, [], "no service command was run");
    assert.equal(loginItem.readInstall(w.dir), null, "and nothing was written");
    await w.assertLeftAlone();
  });
});

/** install and uninstall with a stand-in for the service commands. `onUnload` plays the service manager. */
function installOn(t, w, onUnload) {
  const kept = Object.assign({}, askHelper.LIMITS);
  Object.assign(askHelper.LIMITS, QUICK);
  t.after(() => Object.assign(askHelper.LIMITS, kept));
  const home = path.join(w.root, "home");
  const item = loginItem.describe({ system: "macos", home, uid: 501, node: process.execPath, entry: BIN, port: w.port, stateDir: w.dir });
  const commands = [];
  const lines = [];
  return {
    item,
    commands,
    said: () => lines.join(""),
    installed: () => {
      loginItem.writeItem(item);
      loginItem.writeInstall(w.dir, { system: "macos", label: item.label, login_item: item.path, port: w.port, state_dir: w.dir });
    },
    run: (command) => command.run(["--port", String(w.port), "--state-dir", w.dir], {
      stdout: () => {}, stderr: (text) => lines.push(text), isTTY: true, uid: 501, platform: "darwin", home, canAsk: false, waitMs: 1,
      users: () => ["jo"],
      runner: (program, args) => {
        commands.push(args[0]);
        if (args[0] === "bootout" && onUnload) onUnload();
        return args[0] === "print" ? { status: 113, output: "Could not find service" } : { status: 0, output: "" };
      },
      rootPaths: { resolver: path.join(home, "r"), rule: path.join(home, "p"), daemon: path.join(home, "d") }
    })
  };
}

describe("a stuck helper that a login item runs", () => {
  // launchd ends such a helper by force, some time after the unload.
  function endedLater(w) {
    const pid = JSON.parse(fs.readFileSync(stateDirModule.readyPath(w.dir), "utf8")).pid;
    let asked = false;
    return () => {
      if (asked) return;
      asked = true;
      pollUntil(() => (w.log().match(/failed after \d+ ms: TIMEOUT/g) || []).length >= 6, { timeoutMs: HANG_MS, message: "the wait after the unload to go on past one round" })
        .finally(() => process.kill(pid, "SIGKILL"));
    };
  }

  test("lahe uninstall takes the item out and waits for the helper to end", async (t) => {
    const w = await world(t);
    const i = installOn(t, w, endedLater(w));
    i.installed();
    w.hold();
    assert.equal(await i.run(installCommand.uninstall), EXIT.OK, i.said());
    assert.equal(i.said(), "");
    assert.ok(i.commands.includes("bootout"));
    assert.equal(fs.existsSync(i.item.path), false);
    assert.equal(loginItem.readInstall(w.dir), null);
  });

  test("lahe install goes on to load the new item, and an undone install puts a helper back", async (t) => {
    const w = await world(t);
    const i = installOn(t, w, endedLater(w));
    i.installed();
    w.hold();
    assert.equal(await i.run(installCommand), 1, "no launchd here starts the new one");
    assert.ok(i.commands.includes("bootstrap"), "the new item was loaded: " + i.said());
    assert.doesNotMatch(i.said(), SILENT);
    assert.match(i.said(), /the helper is running on demand again/, "the silent helper counted as running");
  });
});

describe("a helper that answers late is only slow", { concurrency: 3 }, () => {
  // Let go once the command has given up on its first try, so the answer comes
  // after a limit and before the last one, however slow this computer is.
  [
    ["session takeover", (w) => ["session", "takeover", "s_work"], /taken over explicitly; shared helper already running/],
    ["library", (w) => ["library", "--session", "s_work", "--port", String(w.port)], /^Library {3}http/m],
    ["review retire", () => ["review", "retire", "r_work", "--session", "s_work"], /^review r_work retired at /],
    ["serve", (w) => ["serve", "--port", String(w.port)], /already answering/]
  ].forEach(([name, args, said]) => {
    test("lahe " + name, async (t) => {
      const w = await world(t);
      w.hold();
      const run = w.start(args(w), { totalMs: 20000 });
      await pollUntil(() => /try 1 failed .*TIMEOUT/.test(w.log()) || run.child.exitCode !== null, { timeoutMs: HANG_MS, message: "the first try to fail" });
      w.letGo();
      const out = await run.ended;
      assertDone(out, EXIT.OK);
      assert.match(out.stdout, said);
      await w.assertLeftAlone();
    });
  });

  test("lahe status asks again, and has the helper's own answer", async (t) => {
    const w = await world(t);
    const kept = Object.assign({}, askHelper.LIMITS);
    Object.assign(askHelper.LIMITS, { tryMs: 1000, totalMs: 20000 });
    t.after(() => Object.assign(askHelper.LIMITS, kept));
    let tries = 0;
    const out = [];
    const err = [];
    const code = await status.run(["--session", "s_work", "--json", "--state-dir", w.dir], {
      stdout: (text) => out.push(text), stderr: (text) => err.push(text),
      fetch: (url, options) => {
        tries += 1;
        if (tries > 1) return fetch(url, options);
        assert.ok(options.signal, "a try has a limit");
        return new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason)));
      }
    });
    assert.equal(code, EXIT.OK);
    assert.equal(tries, 2);
    assert.equal(err.join(""), "");
    assert.equal(JSON.parse(out[out.length - 1]).liveness.r_work.helper_up, true);
  });

  test("a helper still reading its reviews when the tries' time is up is waited for, up to its own limit", async (t) => {
    const kept = Object.assign({}, askHelper.LIMITS);
    t.after(() => Object.assign(askHelper.LIMITS, kept));
    let asked = 0;
    let readyAt = Infinity;
    const server = http.createServer((req, res) => {
      asked += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(Object.assign({ ok: true }, Date.now() < readyAt ? { starting: true } : {})));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    const port = server.address().port;
    const dir = tempRoot("lahe-late-start-");

    Object.assign(askHelper.LIMITS, { tryMs: 5000, totalMs: 300, startingMs: 60000 });
    readyAt = Date.now() + 1200;
    assert.equal((await askHelper.findAnswering(dir, port)).ok, true);
    assert.ok(asked > 1);

    Object.assign(askHelper.LIMITS, { startingMs: 600 });
    readyAt = Infinity;
    await assert.rejects(askHelper.findAnswering(dir, port), new RegExp("the helper on 127.0.0.1:" + port + " is still starting. It was left running, so run the same command again"));
  });
});

test("a helper that answers is asked no more often than before", async (t) => {
  const w = await world(t);
  const via = await breakingProxy(t, w.port, []);
  const file = stateDirModule.readyPath(w.dir);
  const ready = JSON.parse(fs.readFileSync(file, "utf8"));
  const health = protocol.route("health");
  const read = protocol.route("review.read");
  const retire = protocol.route("review.retire");
  const count = () => ({
    health: via.seen(health.method, health.path), read: via.seen(read.method, read.path), retire: via.seen(retire.method, retire.path)
  });
  // The commands find the helper through service.json.
  const pointAtProxy = () => fs.writeFileSync(file, JSON.stringify(Object.assign({}, ready, { port: via.port })));
  const costs = async (args, code) => {
    pointAtProxy();
    const before = count();
    assertDone(await w.start(args, { tryMs: 20000, totalMs: 60000 }).ended, code || EXIT.OK);
    const after = count();
    return { health: after.health - before.health, read: after.read - before.read, retire: after.retire - before.retire };
  };
  assert.deepEqual(await costs(["session", "takeover", "s_calm"]), { health: 1, read: 0, retire: 0 });
  assert.deepEqual(await costs(["status", "--session", "s_calm", "--json", "--quiet"]), { health: 1, read: 1, retire: 0 }, "a drain: the server proves itself before it gets a token");
  assert.deepEqual(await costs(["monitor", "--session", "s_work"]), { health: 1, read: 1, retire: 0 }, "a monitor's look");
  assert.deepEqual(await costs(["status"]), { health: 1, read: 2, retire: 0 }, "a plain status");
  assert.deepEqual(await costs(["session", "list"]), { health: 0, read: 0, retire: 0 });
  assert.deepEqual(await costs(["review", "retire", "r_none", "--session", "s_calm"], 1), { health: 1, read: 0, retire: 1 }, "a refusal is an answer");
  assert.deepEqual(await costs(["review", "retire", "r_calm", "--session", "s_calm"]), { health: 1, read: 0, retire: 1 });
  fs.writeFileSync(file, JSON.stringify(ready));
});
