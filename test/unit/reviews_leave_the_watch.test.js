/*
 * read-when: Changing which reviews the helper folds on its timer (projection.js), or when its tests fail.
 */

// The projector folds the reply files of every review it watches on a timer,
// and nothing ever left that list: one plain `lahe status` put every review on
// the machine there until the helper restarted. These tests hold it to both
// halves: a look at every review leaves nothing behind, and a review somebody
// still has open is never dropped.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { sitesWorld, writeFile } = require("../helpers/sites_world.js");
const { countFsCalls } = require("../helpers/fs_calls.js");
const agentSessions = require("../../src/service/agent_sessions.js");
const logModule = require("../../src/service/log.js");
const projection = require("../../src/service/projection.js");
const protocol = require("../../src/shared/protocol.js");
const record = require("../../src/shared/record.js");
const stateDir = require("../../src/service/state_dir.js");
const status = require("../../src/cli/commands/status.js");

const KEEP = projection.WATCH_KEEP_MS;

/** A helper holding `count` reviews, each with one item an agent has not answered. */
async function reviewsWorld(t, count) {
  const w = await sitesWorld(t);
  const store = agentSessions.createStore({ dir: w.state });
  const session = store.create({ name: "one" }).id;
  const other = store.create({ name: "two" }).id;
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const file = writeFile(path.join(w.home, "docs", "d" + i), "report.html", "<p>x</p>");
    const id = w.helper.reviews.create({ target_path: file, agent_session_id: i === 0 ? session : other, origins: ["null"] }).id;
    postItem(w.helper.log, id);
    ids.push(id);
  }
  return Object.assign(w, { ids, session, projector: projection.attach({ log: w.helper.log }) });
}

function postItem(log, reviewId) {
  const item = record.newItem({
    id: "itm_one", kind: record.KIND.COMMENT, state: record.STATE.READY, note: "shorten it",
    page_origin: "http://127.0.0.1:4321", page_path: "/", page_title: "Page", page_seq: 1
  });
  const result = log.append(reviewId, [protocol.newEvent({
    event: protocol.EVENT.ITEM_READY, event_id: "e1" + reviewId, review: reviewId, item: item.id, rev: item.rev,
    page_path: "/", page_title: "Page", page_seq: 1, payload: { draft: false, record: item }
  })]);
  assert.deepEqual(result.rejected, []);
}

function reply(dir, reviewId) {
  fs.writeFileSync(stateDir.replyFilePath(dir, reviewId, "replies-claude.jsonl"),
    JSON.stringify({ item: "itm_one", rev: 1, status: "handled", agent: "claude" }) + "\n", { mode: 0o600 });
}

async function runStatus(w, args) {
  const out = [];
  const code = await status.run(args.concat(["--json", "--state-dir", w.state]), { stdout: (s) => out.push(s), stderr: (s) => out.push(s) });
  assert.ok(code === 0, out.join(""));
  return out.join("");
}

const askReview = (w, id, more) => fetch(w.helper.url + protocol.route("review.read").path + "?review=" + id + (more || ""), {
  headers: { [protocol.HEADER.CLIENT]: protocol.CLIENT_CLI, [protocol.HEADER.TOKEN]: w.helper.reviews.get(id).token }
});

/** The state of the one item, as the review.json an agent opens has it. */
function stateOnDisk(dir, reviewId) {
  const parsed = JSON.parse(fs.readFileSync(stateDir.reviewJsonPath(dir, reviewId), "utf8"));
  return parsed.pages.flatMap((page) => page.items)[0].state;
}

for (const count of [4, 40]) {
  test("a status over all " + count + " reviews leaves the timer with no more to do than before it", async (t) => {
    const w = await reviewsWorld(t, count);
    await askReview(w, w.ids[0]);
    const before = await countFsCalls(async () => w.projector.tick());
    assert.deepEqual(w.projector.watching(), [w.ids[0]]);

    const said = await runStatus(w, []);
    w.ids.forEach((id) => assert.ok(said.includes(id), "status named every review"));
    const after = await countFsCalls(async () => w.projector.tick());
    assert.deepEqual(w.projector.watching(), [w.ids[0]]);
    assert.equal(after.calls, before.calls);
  });
}

test("a second status over every review writes no review.json again", async (t) => {
  const w = await reviewsWorld(t, 4);
  await runStatus(w, []);
  const writes = w.projector.counters.writes;
  await runStatus(w, []);
  assert.equal(w.projector.counters.writes, writes);
});

test("a status over every review folds the replies that are waiting", async (t) => {
  const w = await reviewsWorld(t, 2);
  await runStatus(w, []);
  reply(w.state, w.ids[1]);
  await runStatus(w, []);
  assert.equal(stateOnDisk(w.state, w.ids[1]), "handled");
});

test("a session's own drain keeps its reviews on the timer, so a reply lands with nobody asking", async (t) => {
  const w = await reviewsWorld(t, 3);
  await runStatus(w, ["--session", w.session]);
  assert.deepEqual(w.projector.watching(), [w.ids[0]]);
  reply(w.state, w.ids[0]);
  w.projector.tick();
  assert.equal(stateOnDisk(w.state, w.ids[0]), "handled");
});

// ---------------------------------------------------------------------------
// Leaving, on a clock the test holds
// ---------------------------------------------------------------------------

function clockWorld(t, wanted) {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "lahe-watch-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { ms: 1000 };
  const log = logModule.createEventLog({ dir });
  const projector = projection.createProjector({ dir, log, now: () => clock.ms, wanted });
  ["r_a", "r_b"].forEach((id) => { stateDir.ensureReviewDir(dir, id); postItem(log, id); });
  return { dir, clock, log, projector };
}

test("a review nobody has asked about for the whole keep time leaves, and any ask starts the time again", (t) => {
  const w = clockWorld(t);
  w.projector.tickReview("r_a");
  w.projector.tickReview("r_b");
  w.clock.ms += KEEP - 1;
  w.projector.tickReview("r_b");
  w.projector.tick();
  assert.deepEqual(w.projector.watching().sort(), ["r_a", "r_b"]);
  w.clock.ms += 1;
  w.projector.tick();
  assert.deepEqual(w.projector.watching(), ["r_b"]);
});

test("a review that left answers right the first time it is asked about again", (t) => {
  const w = clockWorld(t);
  w.projector.tickReview("r_a");
  w.clock.ms += KEEP;
  w.projector.tick();
  assert.deepEqual(w.projector.watching(), []);
  reply(w.dir, "r_a");
  w.projector.tick();
  assert.equal(stateOnDisk(w.dir, "r_a"), "ready", "nothing folds it while it is off the list");
  w.projector.tickReview("r_a");
  const answer = w.projector.currentProjection("r_a").projection;
  assert.equal(answer.pages[0].items[0].state, "handled");
  assert.equal(stateOnDisk(w.dir, "r_a"), "handled");
  assert.deepEqual(w.projector.watching(), ["r_a"]);
});

test("a review somebody still has open is kept however long it is since the last ask", (t) => {
  const open = new Set(["r_a"]);
  const w = clockWorld(t, (id) => open.has(id));
  w.projector.tickReview("r_a");
  w.projector.tickReview("r_b");
  w.clock.ms += KEEP * 3;
  w.projector.tick();
  assert.deepEqual(w.projector.watching(), ["r_a"]);
  open.clear();
  w.clock.ms += KEEP;
  w.projector.tick();
  assert.deepEqual(w.projector.watching(), []);
});

test("the helper calls a review open while its page beats or an agent listens to its session", async (t) => {
  const w = await reviewsWorld(t, 3);
  const [paged, monitored, neither] = w.ids;
  const store = agentSessions.createStore({ dir: w.state });
  const mine = store.create({ name: "three" }).id;
  w.helper.reviews.get(monitored).agent_session_id = mine;
  store.writeMonitor(mine, { pid: process.pid, handoff_rev: 0 });
  w.helper.reviews.touch(paged, protocol.CLIENT_LAYER);
  const deps = { reviews: w.helper.reviews, agentSessions: store };
  assert.equal(projection.stillOpen(deps, paged, Date.now()), true);
  assert.equal(projection.stillOpen(deps, monitored, Date.now()), true);
  assert.equal(projection.stillOpen(deps, neither, Date.now()), false);
  // A page nobody looks at beats every five minutes, and later still under load.
  assert.equal(projection.stillOpen(deps, paged, Date.now() + KEEP - 60000), true);
  assert.equal(projection.stillOpen(deps, paged, Date.now() + KEEP + 60000), false);
});

/** Every append to a file whose path holds `part` fails as on a full disk, until the answer is called. */
function fullDisk(t, part) {
  const append = fs.appendFileSync;
  const room = () => { fs.appendFileSync = append; };
  t.after(room);
  fs.appendFileSync = function (file, ...rest) {
    if (String(file).includes(part)) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    return append.call(this, file, ...rest);
  };
  return room;
}

test("a review that cannot be written stops neither the timer nor the others, and its answer counts once it can", async (t) => {
  const w = await reviewsWorld(t, 3);
  for (const id of w.ids) await askReview(w, id);
  for (const id of w.ids) reply(w.state, id);
  const second = w.ids[1];
  const said = () => fs.readFileSync(path.join(w.state, "helper.log"), "utf8").split("\n")
    .filter((line) => line.includes(second) && line.includes("ENOSPC")).length;

  let room = fullDisk(t, second);
  for (let i = 0; i < 10; i += 1) w.projector.tick();
  assert.deepEqual(w.ids.map((id) => stateOnDisk(w.state, id)), ["handled", "ready", "handled"]);
  assert.equal(said(), 1, "said once, not at every look");

  room();
  w.projector.tick();
  assert.equal(stateOnDisk(w.state, second), "handled", "the waiting answer was not lost");

  fs.appendFileSync(stateDir.replyFilePath(w.state, second, "replies-claude.jsonl"),
    JSON.stringify({ item: "itm_one", rev: 1, status: "handled", agent: "claude", note: "again" }) + "\n");
  room = fullDisk(t, second);
  w.projector.tick();
  room();
  assert.equal(said(), 2, "a later failure is said again");
});

test("a disk so full that the log takes no line does not end the timer either", async (t) => {
  const w = await reviewsWorld(t, 1);
  await askReview(w, w.ids[0]);
  reply(w.state, w.ids[0]);
  let room = fullDisk(t, w.state);
  assert.doesNotThrow(() => w.projector.tick());
  room();
  room = fullDisk(t, w.ids[0]);
  w.projector.tick();
  room();
  const said = fs.readFileSync(path.join(w.state, "helper.log"), "utf8").split("\n").filter((line) => line.includes("ENOSPC"));
  assert.equal(said.length, 1, "the line the log could not take is said once it can");
});
