/*
 * read-when: Changing what the Library's list keeps between asks (src/service/catalog_reader.js), or when a row is out of date.
 */

// An open Library page asks for the whole list every 15 seconds. The reader
// keeps each review it placed while the files it came from do not move. The
// oracle here is a reader that has kept nothing: after every kind of change,
// both must give the same list.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const catalogReader = require("../../src/server/library/reader.ts");
const catalogSites = require("../../src/server/library/sites.ts");
const sitesModule = require("../../src/server/sites/sites.ts");
const staticServers = require("../../src/server/sites/static-servers.ts");
const fixture = require("../fixtures/catalog_state.js");
const { countFsCalls } = require("../helpers/fs_calls.js");
const { tempRoot, writeFile } = require("../helpers/sites_world.js");

const page = (title) => "<!doctype html><html><head><title>" + title + "</title></head><body><p>x</p></body></html>";

function readerOver(dir, home, sites, readFile) {
  return catalogReader.createReader({
    dir, home, readFile, pidAlive: () => true,
    pages: catalogSites.createCatalogSites({ dir, sites, reviews: {}, port: () => 1483 })
  });
}

function writeMeta(dir, id, meta) {
  const folder = path.join(dir, "reviews", id);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, "meta.json"), JSON.stringify(Object.assign({
    id, token: "t", origins: [], created_at: "2026-10-01T00:00:00.000Z"
  }, meta)));
}

test("after any change, a reader that keeps rows lists what a fresh reader lists", async () => {
  const { dir, home, nowMs } = fixture.install();
  const realHome = fs.realpathSync(home);
  const priorHome = process.env.LAHE_HOME_DIR;
  process.env.LAHE_HOME_DIR = realHome;
  try {
    const sites = sitesModule.createSites({ dir, home: realHome });
    sites.load();
    const store = agentSessions.createStore({ dir });
    const session = store.create({ name: "kept" }).id;
    const docs = path.join(realHome, "kept docs");
    const one = writeFile(docs, "one.html", page("One"));
    const notes = writeFile(docs, "notes.md", "# Notes\n\ntext\n");
    writeMeta(dir, "r_one", { target_path: one, target_paths: [one], agent_session_id: session });
    writeMeta(dir, "r_md", { target_path: notes, target_paths: [notes], source_path: notes, source_paths: [notes], agent_session_id: session });
    writeMeta(dir, "r_folder", { target_path: docs, target_paths: [docs], agent_session_id: session });
    const keeping = readerOver(dir, realHome, sites);
    const away = path.join(realHome, "away.html");
    const changes = [
      ["the first ask", () => {}],
      ["nothing", () => {}],
      ["its folder gets a site", () => sites.bind({ root: docs, mode: "folder", entry: "one.html" })],
      ["a page's title is edited", () => fs.writeFileSync(one, page("One, edited"))],
      ["a Markdown heading is edited", () => fs.writeFileSync(notes, "# Notes, edited\n\ntext\n")],
      ["the document goes away", () => fs.renameSync(one, away)],
      ["the document comes back", () => fs.renameSync(away, one)],
      ["the document becomes a link", () => { fs.renameSync(one, away); fs.symlinkSync(away, one); }],
      ["a page is added to the folder review's folder", () => writeFile(docs, "index.html", page("Index"))],
      ["a review is retired", () => writeMeta(dir, "r_one", { target_path: one, target_paths: [one], agent_session_id: session, retired_at: "2026-10-02T00:00:00.000Z" })],
      ["a review moves to another document", () => writeMeta(dir, "r_md", { target_path: one, target_paths: [one], agent_session_id: session })],
      ["a review moves to the legacy session", () => writeMeta(dir, "r_md", { target_path: one, target_paths: [one] })],
      ["work is logged", () => fs.appendFileSync(path.join(dir, "reviews", "r_one", "events.jsonl"),
        JSON.stringify({ v: 1, event: "review.ended", ts: "2026-11-01T00:00:00.000Z", review: "r_one", id: "e1", data: {} }) + "\n")],
      ["a new review", () => writeMeta(dir, "r_new", { target_path: one, target_paths: [one], agent_session_id: session })],
      ["a review folder goes away", () => fs.renameSync(path.join(dir, "reviews", "r_new"), path.join(home, "r_new"))],
      ["the session is named", () => store.rename ? store.rename(session, "kept, renamed") : null],
      ["the session is closed", () => store.close(session)]
    ];
    for (const [what, change] of changes) {
      change();
      const got = await keeping.list(nowMs);
      const fresh = readerOver(dir, realHome, sites);
      assert.deepEqual(got, await fresh.list(nowMs), "after " + what);
      ["r_one", "r_md", "r_folder", "r_brief"].forEach((id) => {
        assert.deepEqual(keeping.describeReview(id, nowMs), fresh.describeReview(id, nowMs), id + " after " + what);
      });
    }
  } finally {
    if (priorHome === undefined) delete process.env.LAHE_HOME_DIR;
    else process.env.LAHE_HOME_DIR = priorHome;
  }
});

test("a page an old page server starts to vouch for is openable at the next ask", async () => {
  const { dir, home, nowMs } = fixture.install();
  const realHome = fs.realpathSync(home);
  const sites = sitesModule.createSites({ dir, home: realHome });
  sites.load();
  const session = agentSessions.createStore({ dir }).create({ name: "kept" }).id;
  const file = writeFile(path.join(realHome, "loose"), "loose.html", page("Loose"));
  writeMeta(dir, "r_loose", { target_path: file, target_paths: [file], agent_session_id: session });
  const reader = readerOver(dir, realHome, sites);
  await reader.list(nowMs);
  assert.equal(reader.describeReview("r_loose", nowMs).openable, "via-agent");
  const folder = path.join(dir, "agent-sessions", session, "static-servers");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "ss_one.json"), JSON.stringify({
    schema: staticServers.SCHEMA, id: "ss_one", session_id: session, root: path.dirname(file), port: 5000, mounts: {}, started_at: "2026-10-01T00:00:00.000Z"
  }));
  assert.equal(reader.describeReview("r_loose", nowMs).openable, "yes");
});

/** `count` reviews, four to a session, each page in a folder of its own. */
async function listCosts(count, sitesCount) {
  const root = tempRoot("lahe-kept-");
  const dir = path.join(root, "state");
  const home = path.join(root, "home");
  fs.mkdirSync(dir, { mode: 0o700 });
  const store = agentSessions.createStore({ dir });
  const sites = {};
  for (let i = 0; i < sitesCount; i += 1) {
    sites["s" + i] = { root: path.join(home, "p", i < count ? "d" + i : "none" + i), entry: "a.html", mode: "folder", mounts: {}, linked_files: {}, main_checkout: null, worktree_root: null, created_at: "2026-09-01T00:00:00.000Z" };
  }
  fs.writeFileSync(path.join(dir, "sites.json"), JSON.stringify({ version: 1, sites }));
  let session = null;
  for (let i = 0; i < count; i += 1) {
    if (i % 4 === 0) session = store.create({ name: "s" }).id;
    const file = writeFile(path.join(home, "p", "d" + i), "a.html", page("P" + i));
    writeMeta(dir, "r" + String(i).padStart(5, "0"), { target_path: file, target_paths: [file], agent_session_id: session });
  }
  // Past the settling time of a session folder: one that moved in the last two
  // seconds is read again each time, so the count would follow the clock.
  const settled = new Date(Date.now() - 60000);
  fs.readdirSync(path.join(dir, "agent-sessions")).forEach((name) => fs.utimesSync(path.join(dir, "agent-sessions", name), settled, settled));
  const registry = sitesModule.createSites({ dir, home });
  registry.load();
  const reads = [];
  const reader = readerOver(dir, home, registry, (file, encoding) => { reads.push(file); return fs.readFileSync(file, encoding); });
  const now = Date.parse("2026-12-01T00:00:00.000Z");
  const first = await countFsCalls(() => reader.list(now));
  assert.ok(reads.length >= count, "the first ask reads every review");
  reads.length = 0;
  const again = await countFsCalls(() => reader.list(now));
  assert.deepEqual(reads.filter((file) => file !== path.join(dir, "catalog.json")), [], "a second ask reads no review again");
  const describe = await countFsCalls(() => readerOver(dir, home, registry).describeReview("r00000", now));
  assert.equal(describe.result.review, "r00000");
  const listed = again.result.sessions.reduce((sum, s) => sum + s.reviews.length, 0);
  assert.equal(listed, count);
  assert.ok(again.result.sessions.every((s) => s.reviews.every((r) => r.openable === "yes" && r.address)), "every page has its address");
  return { first, again, describe };
}

test("a list costs the same with 5,000 sites as with 100, and a second one builds nothing", async () => {
  const few = await listCosts(100, 100);
  const many = await listCosts(100, 5000);
  assert.equal(many.first.calls, few.first.calls);
  assert.equal(many.again.calls, few.again.calls);
  assert.ok(few.again.calls <= 100 * 12, "a kept review costs a look at each file it came from, not " + few.again.calls + " calls");
});

test("the longest turn of a list does not grow with the reviews", async () => {
  const few = await listCosts(300, 300);
  const many = await listCosts(1200, 1200);
  assert.ok(many.first.longestTurn <= few.first.longestTurn * 1.1, many.first.longestTurn + " calls in one turn, against " + few.first.longestTurn);
  assert.ok(many.first.calls > few.first.calls * 3, "the work was done");
  // A command describes a review with nothing kept: it reads each meta.json once.
  assert.ok(many.describe.calls < 1200 * 6, "describing one review read the others " + many.describe.calls + " calls' worth");
});

test("two pages that ask at once share one look, and one who asks during a look sees what it just wrote", async () => {
  const { dir, home, nowMs } = fixture.install();
  const sites = sitesModule.createSites({ dir, home });
  sites.load();
  const reader = readerOver(dir, home, sites);
  await reader.list(nowMs);
  const alone = await countFsCalls(() => reader.list(nowMs));
  const running = reader.list(nowMs);
  writeMeta(dir, "r_during", { target_path: path.join(home, "gone.html"), agent_session_id: null });
  const asked = await countFsCalls(() => Promise.all([reader.list(nowMs), reader.list(nowMs), reader.list(nowMs)]));
  await running;
  asked.result.forEach((list) => {
    assert.ok(list.sessions.some((s) => s.reviews.some((r) => r.id === "r_during" || r.folded_from.includes("r_during"))), "the new review is listed");
  });
  assert.ok(asked.calls < alone.calls * 3, "three asks shared a look: " + asked.calls + " calls, one alone is " + alone.calls);
});
