// read-when: Changing `lahe library` or `lahe library answer`, or when its tests fail.

// `lahe library` and `lahe library answer` (LAHE Library, Task 1.4, architecture
// "Reaching the Library").
//
// Every helper these tests start runs on a free port and a temporary state
// dir: never 7817, never the real state dir.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/helper-address.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/agent-commands.ts"), require("../../src/contract/library.ts"));
const stateDir = require("../../src/server/store/state-dir.ts");
const agentSessions = Object.assign({}, require("../../src/server/sessions/agent-sessions.ts"), require("../../src/server/sessions/command-block.ts"));
const catalogRequests = Object.assign({}, require("../../src/server/library/requests.ts"), require("../../src/server/library/attach.ts"));
const { startOwnServer, stopOwnServer } = require("../helpers/own_server.js");
const library = require("../../src/cli/commands/library.ts");
const { openLibrary } = require("../../src/cli/library/open-library.ts");
const { onFreePort } = require("../helpers/free_port.js");
const cli = require("../../src/cli/main.ts");

const C = protocol.CATALOG;

/** The Library's own address, at the pages port the helper reports (service.json). */
function libraryAddress(dir) {
  const ready = JSON.parse(fs.readFileSync(stateDir.readyPath(dir), "utf8"));
  return "http://library.lahe.localhost:" + ready.pages.printed_port + protocol.CATALOG_PAGE_PATH;
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-library-command-"));
}


async function run(argv, extra) {
  const stdout = [];
  const stderr = [];
  const code = await library.run(argv, Object.assign({
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text)
  }, extra || {}));
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

test("lahe library is a routed command with its own help", async () => {
  assert.ok(cli.COMMAND_NAMES.includes("library"));
  const help = await run(["--help"]);
  assert.equal(help.code, protocol.CLI_EXIT.OK);
  assert.match(help.stdout, /usage: lahe library/);
  assert.match(help.stdout, /lahe library answer <request-id> --session <id> --status done\|refused --text/);
});

test("lahe library rejects bad usage without starting anything", async () => {
  const dir = tempDir();
  assert.equal((await run(["--session", "../x", "--state-dir", dir])).code, protocol.CLI_EXIT.BAD_USAGE);
  assert.equal((await run(["--bogus", "--state-dir", dir])).code, protocol.CLI_EXIT.BAD_USAGE);
  assert.equal((await run(["--port", "nope", "--state-dir", dir])).code, protocol.CLI_EXIT.BAD_USAGE);
  const unknown = await run(["--session", "s_ghost", "--state-dir", dir, "--port", "1"]);
  assert.equal(unknown.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(unknown.stderr, /unknown agent session "s_ghost"/);
  assert.equal(fs.existsSync(stateDir.readyPath(dir)), false, "no helper was started");
  assert.equal(fs.existsSync(stateDir.catalogAttachPath(dir)), false);
});

test("lahe library starts the helper, attaches the session, and prints the Library's own address", async (t) => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir });
  store.create({ id: "s_agent", name: "document index" });
  store.create({ id: "s_second" });
  t.after(async () => { await stopOwnServer(dir); });

  const started = await onFreePort(
    (p) => run(["--session", "s_agent", "--state-dir", dir, "--port", String(p), "--json"]),
    (out) => out.code !== protocol.CLI_EXIT.OK
  );
  const port = started.port;
  assert.notEqual(port, protocol.DEFAULT_PORT);
  const first = started.result;
  assert.equal(first.code, protocol.CLI_EXIT.OK, first.stderr);
  assert.ok(fs.existsSync(stateDir.readyPath(dir)), "the readiness file appeared in the temporary state dir");
  const printed = JSON.parse(first.stdout.trim());
  assert.deepEqual(Object.keys(printed).sort(), ["attached", "helper_started", "session", "session_created", "url"]);
  assert.equal(printed.session, "s_agent");
  assert.equal(printed.session_created, false);
  assert.equal(printed.url, libraryAddress(dir));
  assert.notEqual(new URL(printed.url).port, String(port), "the Library's address is on the pages port, not the API's");
  assert.equal(printed.helper_started, true);
  assert.equal(printed.attached.session, "s_agent");
  assert.equal(printed.attached.name, "document index");
  const attach = JSON.parse(fs.readFileSync(stateDir.catalogAttachPath(dir), "utf8"));
  assert.equal(attach.session, "s_agent");

  // The same --session again: nothing new is made, and the command says who it is.
  const second = await run(["--session", "s_agent", "--state-dir", dir, "--port", String(port)]);
  assert.equal(second.code, protocol.CLI_EXIT.OK, second.stderr);
  assert.ok(second.stdout.includes(libraryAddress(dir)));
  assert.match(second.stdout, /attached\s+document index \(s_agent\)/);
  assert.equal(JSON.parse(fs.readFileSync(stateDir.catalogAttachPath(dir), "utf8")).session, "s_agent");
  const json = JSON.parse((await run(["--session", "s_agent", "--state-dir", dir, "--port", String(port), "--json"])).stdout.trim());
  assert.equal(json.helper_started, false, "an answering helper is left where it is");
  assert.equal(json.attached.session, "s_agent");
  assert.deepEqual(sessionIds(dir), ["s_agent", "s_second"], "--session never makes a session");

  // A later --session replaces the attach: the last agent to run it is attached.
  const later = await run(["--session", "s_second", "--state-dir", dir, "--port", String(port)]);
  assert.equal(later.code, protocol.CLI_EXIT.OK, later.stderr);
  assert.match(later.stdout, /attached\s+s_second/);
});

// ---------------------------------------------------------------------------
// lahe library with no --session: mint or reuse an agent session
// ---------------------------------------------------------------------------

function sessionIds(dir) {
  return agentSessions.createStore({ dir }).list().map((session) => session.id);
}

function reviewCount(dir) {
  const root = stateDir.reviewsRoot(dir);
  return fs.existsSync(root) ? fs.readdirSync(root).length : 0;
}

test("lahe library with nobody attached mints a session with no reviews, attaches it, and prints its commands", async (t) => {
  const dir = tempDir();
  // The helper is started first, so a port another test took is retried
  // before any session is made (test/helpers/free_port.js).
  const { port } = await onFreePort((p) => startOwnServer(dir, p));
  t.after(async () => { await stopOwnServer(dir); });

  const out = await run(["--name", "library bot", "--state-dir", dir, "--port", String(port)]);
  assert.equal(out.code, protocol.CLI_EXIT.OK, out.stderr);
  const ids = sessionIds(dir);
  assert.equal(ids.length, 1, "exactly one session was made");
  const id = ids[0];
  const session = agentSessions.createStore({ dir }).requireOpen(id);
  assert.equal(session.name, "library bot");
  assert.equal(reviewCount(dir), 0, "the session is not a review");
  assert.equal(JSON.parse(fs.readFileSync(stateDir.catalogAttachPath(dir), "utf8")).session, id);
  assert.ok(fs.existsSync(stateDir.wakeLogPath(dir, id)), "the wake feed exists before its path is printed");

  assert.match(out.stdout, new RegExp("session\\s+" + id + "\\s+\\(started for this agent\\)"));
  assert.ok(out.stdout.includes("Library   " + libraryAddress(dir)));
  assert.match(out.stdout, /attached\s+library bot \(/);
  assert.ok(out.stdout.includes(agentSessions.commandBlock({ dir, session: id })), "the same block lahe review prints");
  assert.ok(out.stdout.includes(protocol.monitorCommand(id, stateDir.flagFor(dir))));
  assert.ok(out.stdout.includes(protocol.drainCommand(id, stateDir.flagFor(dir))));
  assert.ok(out.stdout.includes("lahe session close " + id));
});

test("lahe library with no --session always starts a new session and attaches it, even over an open attached one", async (t) => {
  const dir = tempDir();
  // The helper is started first, so a port another test took is retried
  // before any session is made (test/helpers/free_port.js).
  const { port } = await onFreePort((p) => startOwnServer(dir, p));
  t.after(async () => { await stopOwnServer(dir); });

  // The command cannot tell one agent from another, so it never hands out a
  // session that is already attached: that may be another agent's live one.
  const first = JSON.parse((await run(["--state-dir", dir, "--port", String(port), "--json"])).stdout.trim());
  assert.equal(first.session_created, true);
  assert.equal(first.attached.session, first.session);

  const again = await run(["--name", "second agent", "--state-dir", dir, "--port", String(port)]);
  assert.equal(again.code, protocol.CLI_EXIT.OK, again.stderr);
  const ids = sessionIds(dir);
  assert.equal(ids.length, 2);
  const second = ids.find((id) => id !== first.session);
  assert.equal(JSON.parse(fs.readFileSync(stateDir.catalogAttachPath(dir), "utf8")).session, second);
  assert.equal(agentSessions.createStore({ dir }).read(second).name, "second agent");
  assert.equal(agentSessions.createStore({ dir }).read(first.session).name, undefined, "the first session is untouched");
  assert.equal(again.stderr, "");
  assert.match(again.stdout, /--session/, "the output says to pass --session next time");
});

test("lahe library has no --new-session: a new session is already the default", async () => {
  const dir = tempDir();
  const out = await run(["--new-session", "--state-dir", dir, "--port", "1"]);
  assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(out.stderr, /unknown option "--new-session"/);
  assert.deepEqual(sessionIds(dir), []);
});

test("lahe library --session with --name names that session", async (t) => {
  const dir = tempDir();
  // The helper is started first, so a port another test took is retried
  // before any session is made (test/helpers/free_port.js).
  const { port } = await onFreePort((p) => startOwnServer(dir, p));
  const store = agentSessions.createStore({ dir });
  store.create({ id: "s_agent" });
  t.after(async () => { await stopOwnServer(dir); });

  assert.equal((await run(["--name", "--state-dir", dir])).code, protocol.CLI_EXIT.BAD_USAGE);

  const named = await run(["--session", "s_agent", "--name", "doc agent", "--state-dir", dir, "--port", String(port)]);
  assert.equal(named.code, protocol.CLI_EXIT.OK, named.stderr);
  assert.equal(store.read("s_agent").name, "doc agent");
  assert.deepEqual(sessionIds(dir), ["s_agent"]);
});

// ---------------------------------------------------------------------------
// lahe library answer
// ---------------------------------------------------------------------------

function answerWorld() {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir });
  store.create({ id: "s_agent" });
  store.create({ id: "s_doc" });
  store.create({ id: "s_other" });
  store.writeMonitor("s_agent", { pid: process.pid, handoff_rev: 0 });
  catalogRequests.writeAttach(dir, "s_agent", Date.now());
  const queue = catalogRequests.createQueue({ dir });
  const request = queue.append({ action: "pickup", review: "r_doc", session: "s_doc", for: "s_agent" }, Date.now()).request;
  return { dir, store, queue, request };
}

function answerArgs(w, id, extra) {
  return ["answer", id, "--session", "s_agent", "--status", "done", "--text", "watching it", "--state-dir", w.dir]
    .concat(extra || []);
}

test("lahe library answer marks the request answered", async () => {
  const w = answerWorld();
  const out = await run(answerArgs(w, w.request.id));
  assert.equal(out.code, protocol.CLI_EXIT.OK, out.stderr);
  assert.match(out.stdout, new RegExp("answered " + w.request.id + ": done"));
  const state = w.queue.requestsAt(Date.now())("r_doc");
  assert.equal(state.state, "done");
  assert.equal(state.text, "watching it");
});

test("lahe library answer refuses an unknown id with BAD_USAGE", async () => {
  const w = answerWorld();
  const out = await run(answerArgs(w, "cq_0000000000000000"));
  assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(out.stderr, /no Library request cq_0000000000000000/);
});

test("lahe library answer refuses a --session that is not the request's `for`", async () => {
  const w = answerWorld();
  const args = answerArgs(w, w.request.id);
  args[args.indexOf("s_agent")] = "s_other";
  const out = await run(args);
  assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(out.stderr, /for agent session s_agent, not s_other/);
  assert.equal(w.queue.requestsAt(Date.now())("r_doc").state, "waiting");
});

test("lahe library answer refuses an expired request", async () => {
  const w = answerWorld();
  const out = await run(answerArgs(w, w.request.id), { now: Date.parse(w.request.at) + C.REQUEST_EXPIRY_MS });
  assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(out.stderr, /has expired/);
});

test("lahe library answer refuses a second answer and prints the first", async () => {
  const w = answerWorld();
  assert.equal((await run(answerArgs(w, w.request.id))).code, protocol.CLI_EXIT.OK);
  const again = answerArgs(w, w.request.id);
  again[again.indexOf("watching it")] = "second thoughts";
  const out = await run(again);
  assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(out.stderr, /already answered/);
  assert.match(out.stderr, /done: watching it/);
});

test("lahe library answer takes ANSWER_TEXT_MAX characters and refuses one more", async () => {
  const w = answerWorld();
  const long = answerArgs(w, w.request.id);
  long[long.indexOf("watching it")] = "x".repeat(C.ANSWER_TEXT_MAX + 1);
  const over = await run(long);
  assert.equal(over.code, protocol.CLI_EXIT.BAD_USAGE);
  assert.match(over.stderr, new RegExp("at most " + C.ANSWER_TEXT_MAX + " characters"));
  long[long.indexOf("x".repeat(C.ANSWER_TEXT_MAX + 1))] = "x".repeat(C.ANSWER_TEXT_MAX);
  assert.equal((await run(long)).code, protocol.CLI_EXIT.OK);
});

test("lahe library answer needs its id, --session, --status and --text", async () => {
  const w = answerWorld();
  const cases = [
    ["answer", "--session", "s_agent", "--status", "done", "--text", "x", "--state-dir", w.dir],
    ["answer", w.request.id, "--status", "done", "--text", "x", "--state-dir", w.dir],
    ["answer", w.request.id, "--session", "s_agent", "--text", "x", "--state-dir", w.dir],
    ["answer", w.request.id, "--session", "s_agent", "--status", "maybe", "--text", "x", "--state-dir", w.dir],
    ["answer", w.request.id, "--session", "s_agent", "--status", "done", "--state-dir", w.dir]
  ];
  for (const argv of cases) {
    const out = await run(argv);
    assert.equal(out.code, protocol.CLI_EXIT.BAD_USAGE, argv.join(" "));
  }
  assert.equal(w.queue.requestsAt(Date.now())("r_doc").state, "waiting");
});

test("lahe library closes the session it just created when service.json names no port", async () => {
  const dir = tempDir();
  // A helper that says it is up but never wrote a port.
  const upWithNoPort = async () => ({ state: "running", change: "none", health: { ok: true } });
  let stderr = "";
  const streams = { out: () => {}, err: (text) => { stderr += text; } };
  const args = { action: "print", stateDir: dir, session: null, name: null, json: true, port: null };
  const code = await openLibrary(args, dir, streams, Date.now(), upWithNoPort);
  assert.equal(code, protocol.CLI_EXIT.HELPER_UNREACHABLE, stderr);
  const store = agentSessions.createStore({ dir });
  const made = store.list();
  assert.equal(made.length, 1, "the one session the call made");
  assert.ok(made[0].closed_at, "closed again, since it was never handed out");
  assert.equal(fs.existsSync(stateDir.catalogAttachPath(dir)), false, "nothing attached");
});
