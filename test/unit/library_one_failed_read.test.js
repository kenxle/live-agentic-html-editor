// read-when: Changing what the Library, the menu bar's summary or the sweep does when a state file cannot be read, or when this fails.

// One moment without file handles must not change what anything says or does.
// Each row fails ONE read of one file, in one of the four askers (the list, the
// menu bar's count, the sweep, the server's held reviews), and asks all four
// again. "Cold" rows fail it before anything has ever been read.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../../src/contract/library.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const reviewFiles = require("../../src/server/store/review-files.ts");
const summaryModule = require("../../src/server/menu-bar/summary.ts");
const catalogReader = require("../../src/server/library/reader.ts");
const catalogActions = require("../../src/server/library/actions.ts");
const catalogStore = require("../../src/server/library/store.ts");
const fixture = require("../fixtures/menubar/state.js");

const BEAT = protocol.CATALOG.POLL_MS;
const HOUR = 60 * 60 * 1000;
const CODES = ["EMFILE", "EACCES", "EIO"];

/**
 * Three Library-made sessions, each kept open by one thing alone: s_own by the
 * review it owns, s_mon by its live monitor, s_cmd by its last command.
 */
function makeWorld(t) {
  const state = fixture.createState();
  const T = Date.now();
  state.seed(T - 60000);
  state.clock.iso = new Date(T - 2 * HOUR).toISOString();
  ["s_own", "s_mon", "s_cmd"].forEach((id) => {
    state.sessions.create({ id, name: "name of " + id, created_by: protocol.CATALOG.CREATED_BY_LIBRARY });
  });
  state.clock.iso = null;
  const ahead = new Date(T + 60000).toISOString();
  state.sessions.writeMonitor("s_mon", { pid: process.pid, handoff_rev: 0, at: ahead });
  stateDir.writeAtomic(stateDir.activityPath(state.dir, "s_cmd"), JSON.stringify({ at: ahead }) + "\n");
  state.review("r_a", { session: "s_own", title: "Doc A", doc: "docs/a.md" });
  const item = state.item("r_a", { page_title: "Doc A" });
  state.reply("r_a", item, { status: "question", ts: new Date(T - 10000).toISOString() });

  reviewFiles.hold(state.dir);
  t.after(() => reviewFiles.release(state.dir));

  const clock = { ms: T };
  const reader = catalogReader.createReader({
    dir: state.dir,
    home: state.home,
    readFile: (file, encoding) => fs.readFileSync(file, encoding),
    pidAlive: () => true
  });
  const summary = summaryModule.createSummary({
    dir: state.dir,
    reader,
    reviews: fixture.holders({}),
    now: () => clock.ms,
    version: "0.4.0",
    startedAt: "2026-10-20T08:00:00.000Z",
    libraryUrl: () => "u",
    budgetMs: Infinity
  });
  const actions = catalogActions.createCatalogActions({
    dir: state.dir,
    reader,
    queue: { readAttached: () => null },
    store: catalogStore.createCatalogStore({ dir: state.dir }),
    sessions: state.sessions,
    log: () => {},
    pidAlive: () => true
  });
  return { state, T, clock, reader, summary, actions };
}

const ASKERS = {
  list: async (w) => {
    const list = await w.reader.list(w.clock.ms);
    return list.sessions.map((s) => ({
      id: s.id,
      name: s.name,
      watching: s.watching ? s.watching.state : null,
      rows: s.reviews.map((r) => ({
        id: r.id,
        title: r.display_name,
        openable: r.openable,
        kind: r.kind,
        waiting: r.waiting,
        total: r.total,
        // The newest work in the log, never review.json's own time.
        last: Date.parse(r.last) - w.T,
        unreadable: r.unreadable
      }))
    }));
  },
  count: async (w) => {
    w.clock.ms += BEAT;
    const answer = w.summary.read();
    return {
      waiting: answer.waiting_on_you.documents.map((d) => d.review),
      recent: answer.recent.items.map((r) => r.title),
      open: answer.sessions.open,
      connected: answer.sessions.connected.items.map((s) => s.session).sort()
    };
  },
  sweep: async (w) => (await w.actions.sweepLibrarySessions(w.clock.ms)).closed,
  held: async (w) => reviewFiles.read(w.state.dir).map((one) => one.id).sort()
};

async function askAll(w) {
  const out = {};
  for (const [name, ask] of Object.entries(ASKERS)) out[name] = await ask(w);
  return out;
}

function touch(file) {
  const at = new Date();
  fs.utimesSync(file, at, at);
}

function rewrite(file) {
  stateDir.writeAtomic(file, fs.readFileSync(file, "utf8"));
}

const TARGETS = {
  "the listing of reviews": { file: (w) => stateDir.reviewsRoot(w.state.dir), moved: touch, listing: true },
  "the listing of agent-sessions": { file: (w) => stateDir.agentSessionsRoot(w.state.dir), moved: touch, listing: true },
  "meta.json": {
    file: (w) => stateDir.metaPath(w.state.dir, "r_a"),
    // As the helper does after its own write: the held copy looks again.
    moved: (file, w) => {
      rewrite(file);
      reviewFiles.wrote(w.state.dir, "r_a");
    }
  },
  "session.json": { file: (w) => stateDir.agentSessionPath(w.state.dir, "s_own"), moved: rewrite },
  "summary.json": { file: (w) => path.join(w.state.dir, "summary.json"), moved: () => {} },
  "monitor.json": { file: (w) => stateDir.monitorPath(w.state.dir, "s_mon"), moved: rewrite },
  "activity.json": { file: (w) => stateDir.activityPath(w.state.dir, "s_cmd"), moved: rewrite },
  "an events.jsonl": { file: (w) => stateDir.eventsPath(w.state.dir, "r_a"), moved: touch }
};

/** Run `act` with the first read, open or listing of `target` refused. */
async function refusingOnce(target, code, act) {
  const real = { readFileSync: fs.readFileSync, openSync: fs.openSync, readdirSync: fs.readdirSync };
  let refused = false;
  for (const name of Object.keys(real)) {
    fs[name] = function (file) {
      if (!refused && file === target) {
        refused = true;
        throw Object.assign(new Error(code + ": refused once"), { code });
      }
      return real[name].apply(fs, arguments);
    };
  }
  try {
    return await act();
  } finally {
    Object.assign(fs, real);
  }
}

/** What every asker answers when nothing fails. */
const EXPECTED = {
  list: [{
    id: "s_own",
    name: "name of s_own",
    watching: null,
    rows: [{ id: "r_a", title: "Doc A", openable: "via-agent", kind: "static", waiting: 0, total: 1, last: -10000, unreadable: false }]
  }],
  count: { waiting: ["r_a"], recent: ["Doc A"], open: 3, connected: ["s_cmd", "s_mon"] },
  sweep: [],
  held: ["r_a"]
};

const cutoffBytes = (w) => fs.readFileSync(path.join(w.state.dir, "summary.json"), "utf8");

test("with nothing refused, every asker answers what the rows expect", async (t) => {
  assert.deepEqual(await askAll(makeWorld(t)), EXPECTED);
});

for (const [targetName, target] of Object.entries(TARGETS)) {
  for (const code of CODES) {
    for (const askerName of Object.keys(ASKERS)) {
      test("warm: " + code + " on " + targetName + " in the " + askerName + " changes nothing, at once or next", async (t) => {
        const w = makeWorld(t);
        const before = await askAll(w);
        const cutoff = cutoffBytes(w);
        const file = target.file(w);
        target.moved(file, w);
        const atOnce = await refusingOnce(file, code, () => ASKERS[askerName](w));
        assert.deepEqual(atOnce, before[askerName], "at once");
        assert.deepEqual(await askAll(w), before, "at the next ask");
        assert.equal(cutoffBytes(w), cutoff, "summary.json's bytes");
      });

      test("cold: " + code + " on " + targetName + " in the " + askerName + " is an error or harmless, and the next ask is right", async (t) => {
        const w = makeWorld(t);
        const cutoff = cutoffBytes(w);
        const file = target.file(w);
        let atOnce;
        let failed = false;
        try {
          atOnce = await refusingOnce(file, code, () => ASKERS[askerName](w));
        } catch (err) {
          failed = true;
        }
        if (!failed && askerName === "sweep") assert.deepEqual(atOnce, [], "nothing closed");
        // Never an empty answer for a folder that could not be listed. The held
        // reviews are what the server has in memory, so before a first listing
        // there is nothing to hold.
        if (!failed && target.listing && askerName !== "held") assert.deepEqual(atOnce, EXPECTED[askerName]);
        assert.deepEqual(await askAll(w), EXPECTED, "at the next ask");
        assert.equal(cutoffBytes(w), cutoff, "summary.json's bytes");
      });
    }
  }
}

test("a meta.json that could never be read: no session is closed while that is so", async (t) => {
  const w = makeWorld(t);
  w.state.clock.iso = new Date(w.clock.ms - 2 * HOUR).toISOString();
  w.state.sessions.create({ id: "s_idle", created_by: protocol.CATALOG.CREATED_BY_LIBRARY });
  const meta = stateDir.metaPath(w.state.dir, "r_a");
  const real = fs.readFileSync;
  fs.readFileSync = function (file) {
    if (file === meta) throw Object.assign(new Error("EACCES: never"), { code: "EACCES" });
    return real.apply(fs, arguments);
  };
  t.after(() => { fs.readFileSync = real; });
  assert.deepEqual(await ASKERS.sweep(w), []);
  assert.deepEqual(await ASKERS.sweep(w), []);
  fs.readFileSync = real;
  assert.deepEqual(await ASKERS.sweep(w), ["s_idle"], "once it reads, the idle one goes and the owner stays");
});

test("a held meta.json that is damaged now is dropped from the held reviews, as before", async (t) => {
  const w = makeWorld(t);
  assert.deepEqual(await ASKERS.held(w), ["r_a"]);
  stateDir.writeAtomic(stateDir.metaPath(w.state.dir, "r_a"), "{ torn");
  await reviewFiles.tick(w.state.dir);
  assert.deepEqual(await ASKERS.held(w), []);
});

test("a cutoff that cannot be written is held, and written on a later beat", async (t) => {
  const w = makeWorld(t);
  const file = path.join(w.state.dir, "summary.json");
  fs.renameSync(file, file + ".aside");
  const real = fs.writeFileSync;
  const rename = fs.renameSync;
  let full = true;
  fs.renameSync = function (from, to) {
    if (full && to === file) throw Object.assign(new Error("ENOSPC: full"), { code: "ENOSPC" });
    return rename.apply(fs, arguments);
  };
  t.after(() => { fs.renameSync = rename; fs.writeFileSync = real; });
  w.clock.ms += BEAT;
  const first = w.clock.ms;
  w.summary.read();
  assert.equal(fs.existsSync(file), false);
  full = false;
  w.clock.ms += BEAT;
  w.summary.read();
  assert.equal(Date.parse(JSON.parse(cutoffBytes(w)).seeded_at), first, "the time it was first worked out");
});

test("a session.json that can never be read costs the menu bar no waiting reply", async (t) => {
  const w = makeWorld(t);
  const file = stateDir.agentSessionPath(w.state.dir, "s_own");
  const real = fs.readFileSync;
  fs.readFileSync = function (name) {
    if (name === file) throw Object.assign(new Error("EACCES: never"), { code: "EACCES" });
    return real.apply(fs, arguments);
  };
  t.after(() => { fs.readFileSync = real; });
  assert.deepEqual((await ASKERS.count(w)).waiting, ["r_a"]);
});
