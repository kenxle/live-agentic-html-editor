// read-when: Changing what a `lahe monitor` poll reads, or how it finds its session's reviews.

// A monitor polls all day, so a quiet poll costs work for the session's own
// reviews and not for every review on the machine. It also has to give the same
// answer a fresh read of the disk would, so each way ownership can change under
// a running monitor is pinned here.
//
// The monitor runs for real against a temp state folder. The `wait` seam is the
// gap between two polls: a test changes the disk there.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const monitor = require("../../src/cli/commands/monitor.ts");
const protocol = Object.assign({}, require("../../src/contract/events.ts"), require("../../src/contract/agent-commands.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const stateDir = require("../../src/server/store/state-dir.ts");
const logModule = require("../../src/server/store/event-log.ts");
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const sitesModule = require("../../src/server/sites/sites.ts");

const MINE = "s_mine";
const THEIRS = "s_theirs";

function metaOf(owner, extra) {
  return JSON.stringify(Object.assign({ token: "t".repeat(8), origins: [] },
    owner ? { agent_session_id: owner } : {}, extra || {}));
}

/** meta.json as the helper writes it: whole, and renamed into place. */
function writeMeta(dir, reviewId, owner, extra) {
  stateDir.ensureReviewDir(dir, reviewId);
  stateDir.writeAtomic(stateDir.metaPath(dir, reviewId), metaOf(owner, extra));
  // A review with no log has nothing to read, so each one gets its first event.
  const log = logModule.createEventLog({ dir });
  if (log.read(reviewId).length) return;
  log.append(reviewId, [
    protocol.newEvent({ event: protocol.EVENT.REVIEW_CREATED, event_id: "ev_created", review: reviewId, payload: {} })
  ]);
}

/** One ready comment nobody has answered. */
function addItem(dir, reviewId) {
  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "please look",
    page_origin: "http://127.0.0.1:8000",
    page_path: "/report.html",
    page_seq: 1
  });
  logModule.createEventLog({ dir }).append(reviewId, [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "ev_" + Math.random().toString(16).slice(2),
      review: reviewId,
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: false, record: item }
    })
  ]);
}

function world(others) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-monitor-cost-")));
  const store = agentSessions.createStore({ dir });
  store.create({ id: MINE });
  store.create({ id: THEIRS });
  writeMeta(dir, "r_mine", MINE);
  for (let i = 0; i < (others || 0); i += 1) writeMeta(dir, "r_other_" + String(i).padStart(4, "0"), THEIRS);
  return { dir, store };
}

/**
 * Run a monitor on MINE. `between(n)` runs in the gap after poll n. A monitor
 * still waiting after `polls` polls has its session closed, so a missed wake
 * fails an assertion instead of hanging.
 */
async function watch(w, between, polls) {
  const out = [];
  const err = [];
  let waits = 0;
  const code = await monitor.run(["--session", MINE, "--state-dir", w.dir], {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    wait: async () => {
      waits += 1;
      if (waits >= (polls || 4)) w.store.close(MINE);
      else if (between) between(waits);
    }
  });
  return { code, stdout: out.join(""), stderr: err.join(""), waits };
}

function assertWoken(run, message) {
  assert.equal(run.code, protocol.CLI_EXIT.OK, message + "\n" + run.stderr);
  assert.match(run.stdout, /1 item waiting/, message);
}

function assertQuiet(run, message) {
  assert.equal(run.code, protocol.CLI_EXIT.SESSION_CLOSED, message + "\n" + run.stdout + run.stderr);
  assert.equal(run.stdout, "", message);
}

/** Every file under `dir` the second quiet poll reads or stats. */
async function secondPollCost(t, w) {
  const seen = { read: [], stat: [] };
  let counting = false;
  const wrap = (name, list) => {
    const real = fs[name];
    t.mock.method(fs, name, function (target, ...rest) {
      if (counting && typeof target === "string" && target.startsWith(w.dir)) list.push(path.relative(w.dir, target));
      return real.call(fs, target, ...rest);
    });
  };
  wrap("readFileSync", seen.read);
  wrap("openSync", seen.read);
  wrap("statSync", seen.stat);
  wrap("lstatSync", seen.stat);
  const run = await watch(w, (n) => { counting = n === 1; }, 3);
  t.mock.restoreAll();
  assertQuiet(run, "nothing was waiting");
  return seen;
}

test("a quiet poll reads and stats no more files when the other sessions' reviews double", async (t) => {
  const small = await secondPollCost(t, world(300));
  const large = await secondPollCost(t, world(600));
  assert.equal(large.read.length, small.read.length, "files read per quiet poll");
  // Other sessions' reviews are stat'ed a fixed number at a time, taking turns.
  // The session's own review can fall inside a turn, so allow that one.
  assert.ok(Math.abs(large.stat.length - small.stat.length) <= 1,
    "files stat'ed per quiet poll: " + small.stat.length + " then " + large.stat.length);
  assert.ok(small.read.length < 30, "read " + small.read.length + " files: " + small.read.slice(0, 40).join(", "));
  assert.equal(large.read.filter((file) => file.includes("r_other_")).length, 0, "no other session's review is opened");
});

test("a quiet poll does not read the sites registry, which only the printed address needs", async (t) => {
  const w = world(0);
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-monitor-site-")));
  const page = path.join(work, "page.html");
  fs.writeFileSync(page, "<html></html>");
  writeMeta(w.dir, "r_mine", MINE, { target_path: page });
  addItem(w.dir, "r_mine");
  w.store.writeDelivered(MINE, { handoff_rev: 0, keys: [] });
  const registry = sitesModule.createSites({ dir: w.dir, home: path.dirname(work) });
  registry.load();
  registry.bind({ root: work, mode: "folder", entry: "page.html" });

  const read = [];
  const real = fs.readFileSync;
  t.mock.method(fs, "readFileSync", function (target, ...rest) {
    read.push(String(target));
    return real.call(fs, target, ...rest);
  });
  // The item is delivered by the first monitor; the second one waits on it.
  assertWoken(await watch(w), "the first monitor delivers the item");
  read.length = 0;
  assertQuiet(await watch(w), "the delivered item does not wake it again");
  t.mock.restoreAll();
  assert.equal(read.filter((file) => /sites\.(json|log)$/.test(file)).length, 0);
});

test("a review created while the monitor runs wakes it, with no helper having heard of it", async () => {
  const w = world(5);
  assertWoken(await watch(w, (n) => {
    if (n !== 1) return;
    writeMeta(w.dir, "r_new", MINE);
    addItem(w.dir, "r_new");
  }), "new review");
});

test("a legacy review adopted while the monitor runs wakes it", async () => {
  const w = world(5);
  writeMeta(w.dir, "r_old", null);
  addItem(w.dir, "r_old");
  assertWoken(await watch(w, (n) => { if (n === 2) writeMeta(w.dir, "r_old", MINE); }), "adopted review");
});

test("a meta.json rewritten in place, not replaced, is read again", async () => {
  const w = world(5);
  writeMeta(w.dir, "r_old", "legacy");
  addItem(w.dir, "r_old");
  assertWoken(await watch(w, (n) => {
    if (n === 1) fs.writeFileSync(stateDir.metaPath(w.dir, "r_old"), metaOf(MINE));
  }), "rewritten in place");
});

test("an unreadable meta.json is read again once it is repaired", async () => {
  const w = world(5);
  writeMeta(w.dir, "r_torn", MINE);
  addItem(w.dir, "r_torn");
  fs.writeFileSync(stateDir.metaPath(w.dir, "r_torn"), "{ torn");
  assertWoken(await watch(w, (n) => { if (n === 2) writeMeta(w.dir, "r_torn", MINE); }), "repaired review");
});

test("a review moved away from this session stops waking it", async () => {
  const w = world(5);
  assertQuiet(await watch(w, (n) => {
    if (n !== 1) return;
    writeMeta(w.dir, "r_mine", THEIRS);
    addItem(w.dir, "r_mine");
  }), "moved away");
});

test("a move from another session that service.json reports is seen on the next poll", async () => {
  const w = world(600);
  addItem(w.dir, "r_other_0450");
  const run = await watch(w, (n) => {
    if (n !== 1) return;
    writeMeta(w.dir, "r_other_0450", MINE);
    stateDir.writeAtomic(stateDir.readyPath(w.dir), JSON.stringify({ reviews: { r_other_0450: { agent_session_id: MINE } } }));
  });
  assertWoken(run, "moved here");
  assert.equal(run.waits, 1);
});

test("a move from another session that nothing reports is still found within a few polls", async () => {
  const w = world(600);
  addItem(w.dir, "r_other_0450");
  assertWoken(await watch(w, (n) => {
    if (n === 1) writeMeta(w.dir, "r_other_0450", MINE);
  }, 10), "moved by hand");
});

test("a stale service.json that claims another session's review does not wake it", async () => {
  const w = world(5);
  addItem(w.dir, "r_other_0001");
  stateDir.writeAtomic(stateDir.readyPath(w.dir), JSON.stringify({ reviews: { r_other_0001: { agent_session_id: MINE }, r_gone: { agent_session_id: MINE } } }));
  assertQuiet(await watch(w), "the disk says it is not ours");
});

test("a half-written service.json changes nothing", async () => {
  const w = world(5);
  assertWoken(await watch(w, (n) => {
    if (n !== 1) return;
    fs.writeFileSync(stateDir.readyPath(w.dir), "{\"reviews\": {");
    addItem(w.dir, "r_mine");
  }), "partial service.json");
});

test("a retired review of this session is still listed", async () => {
  const w = world(5);
  assertWoken(await watch(w, (n) => {
    if (n !== 1) return;
    writeMeta(w.dir, "r_mine", MINE, { retired_at: new Date().toISOString() });
    addItem(w.dir, "r_mine");
  }), "retired review");
});
