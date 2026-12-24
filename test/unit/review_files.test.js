/*
 * read-when: Changing how the helper reads every review's meta.json, or how a recorded path is compared with a page's file, or when its tests fail.
 */

// A page load used to look at every review's meta.json and resolve every
// recorded path. Now the helper keeps both. These tests hold it to two things:
// a load's file system calls do not grow with the reviews or the sites on the
// machine, and a change made by anyone who writes a meta.json is seen on the
// very next load.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { sitesWorld, writeFile, getPage, raw, siteHost } = require("../helpers/sites_world.js");
const childProcess = require("node:child_process");
const { countFsCalls } = require("../helpers/fs_calls.js");
const protocol = require("../../src/contract/routes.ts");
const reviewFiles = require("../../src/server/store/review-files.ts");
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const projection = require("../../src/server/store/projection.ts");
const siteIndex = require("../../src/server/sites/site-index.ts");

const PAGE = "<!doctype html><html><head><title>p</title></head><body><p>x</p></body></html>";
const answers = (page) => (/data-lahe-review="([^"]*)"/.exec(page.text) || [])[1] || null;

/** A helper over `count` reviews of files that all have one name, each on its own site. */
async function manyWorld(t, count) {
  // Without the helper's 15-second timer: on a slow machine its look in turn
  // lands inside a counted request, and its calls are counted as the request's.
  const w = await sitesWorld(t, { helper: { schedule: () => null } });
  // Nor the 5-second look at reply files, for the same reason.
  projection.attach({ log: w.helper.log }).stop();
  const session = agentSessions.createStore({ dir: w.state }).create({ name: "t" }).id;
  // The disk is written the way another process leaves it, before the first ask.
  for (let i = 0; i < count; i += 1) {
    const file = writeFile(path.join(w.home, "runs", "run-" + i), "report.html", PAGE);
    const id = "r" + String(i).padStart(6, "0");
    fs.mkdirSync(path.join(w.state, "reviews", id), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(w.state, "reviews", id, "meta.json"), JSON.stringify({
      id, token: "t" + i, origins: [], target_path: file, target_paths: [file], agent_session_id: session,
      created_at: "2026-10-01T00:00:00.000Z"
    }));
  }
  return { ...w, session };
}

async function costs(t, count) {
  const w = await manyWorld(t, count);
  const real = (i) => fs.realpathSync(path.join(w.home, "runs", "run-" + i));
  const bound = w.helper.sites.bind({ root: real(3), mode: "folder", entry: "report.html" });
  const list = w.helper.sites.list();
  for (let i = 0; i < count; i += 1) list.push({ name: "s" + i, site: { root: "/h/run-" + i, mode: "folder", mounts: {}, linked_files: {} } });
  const index = siteIndex.createSiteIndex(list);
  w.helper.sites.index = () => index;
  w.helper.sites.list = () => { throw new Error("a request walked every site"); };
  const first = await getPage(w, bound.name, "/report.html");
  assert.equal(answers(first), "r000003");
  // Past the settling time of the reviews folder, or each ask lists it again.
  const older = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(w.state, "reviews"), older, older);
  await getPage(w, bound.name, "/report.html");
  const page = await countFsCalls(async () => {
    assert.equal(answers(await getPage(w, bound.name, "/report.html")), "r000003");
  });
  const origin = "http://" + siteHost(w, bound.name);
  const headers = { host: "127.0.0.1:" + w.helper.port, origin, "x-lahe-client": "layer", "x-lahe-token": "t3" };
  const records = await countFsCalls(async () => {
    const res = await raw(w.helper.port, { path: protocol.route("records.read").path + "?review=r000003&page_path=%2Freport.html", headers });
    assert.equal(res.status, 200, res.text);
  });
  return { page: page.calls, records: records.calls };
}

test("a page load and a records read make as many file system calls with 1,500 reviews as with 100", async (t) => {
  const few = await costs(t, 100);
  const many = await costs(t, 1500);
  assert.deepEqual(many, few);
});

test("a review another process writes answers on the next load, with more reviews than one ask rechecks", async (t) => {
  const w = await manyWorld(t, reviewFiles.RECHECK * 5);
  const folder = path.join(w.home, "docs");
  const file = writeFile(folder, "fresh.html", PAGE);
  const bound = w.helper.sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry: "fresh.html" });
  assert.equal(answers(await getPage(w, bound.name, "/fresh.html")), null);
  const inAnotherProcess = (body) => {
    childProcess.execFileSync(process.execPath, ["-e",
      "const s=require(process.argv[1]+'/src/server/store/reviews.ts');const l=require(process.argv[1]+'/src/server/store/event-log.ts');" +
      "const dir=process.argv[2];const r=s.createReviews({dir,log:l.createEventLog({dir})});r.loadFromDisk();r.create(JSON.parse(process.argv[3]));",
      path.join(__dirname, "..", ".."), w.state, JSON.stringify(body)]);
  };
  inAnotherProcess({ id: "rmade", target_path: file, agent_session_id: w.session, origins: ["null"] });
  assert.equal(answers(await getPage(w, bound.name, "/fresh.html")), "rmade", "a review made elsewhere");
  const second = writeFile(folder, "second.html", PAGE);
  inAnotherProcess({ id: "r000009", target_path: second, agent_session_id: w.session, origins: ["null"] });
  assert.equal(answers(await getPage(w, bound.name, "/second.html")), "r000009", "a page added to an old review elsewhere");
});

test("a review recorded through a folder link follows the link to the newest run", async (t) => {
  const w = await sitesWorld(t);
  const runs = path.join(w.home, "runs");
  ["one", "two"].forEach((run) => writeFile(path.join(runs, run), "report.html", PAGE));
  const link = path.join(runs, "current");
  fs.symlinkSync("one", link);
  const session = agentSessions.createStore({ dir: w.state }).create({ name: "t" }).id;
  const made = w.helper.reviews.create({ target_path: path.join(link, "report.html"), agent_session_id: session, origins: ["null"] });
  const site = (run) => w.helper.sites.bind({ root: fs.realpathSync(path.join(runs, run)), mode: "folder", entry: "report.html" }).name;
  const one = site("one");
  const two = site("two");
  assert.equal(answers(await getPage(w, one, "/report.html")), made.id);
  assert.equal(answers(await getPage(w, two, "/report.html")), null);
  fs.renameSync(link, path.join(runs, "previous"));
  fs.symlinkSync("two", link);
  assert.equal(answers(await getPage(w, two, "/report.html")), made.id, "the run the link names now");
  assert.equal(answers(await getPage(w, one, "/report.html")), null, "and not the run it named before");
});

test("a recorded file that was missing at first answers once it is there", async (t) => {
  const w = await sitesWorld(t);
  const real = path.join(w.home, "real");
  fs.mkdirSync(real);
  fs.symlinkSync(real, path.join(w.home, "spelled"));
  const session = agentSessions.createStore({ dir: w.state }).create({ name: "t" }).id;
  const made = w.helper.reviews.create({ target_path: path.join(w.home, "spelled", "later.html"), agent_session_id: session, origins: ["null"] });
  const bound = w.helper.sites.bind({ root: fs.realpathSync(real), mode: "folder", entry: "later.html" });
  writeFile(real, "other.html", PAGE);
  await getPage(w, bound.name, "/other.html");
  writeFile(real, "later.html", PAGE);
  assert.equal(answers(await getPage(w, bound.name, "/later.html")), made.id);
});

test("a folder that becomes a link, and a meta.json changed by hand, are seen once the timer has gone round", async (t) => {
  let tick = null;
  const w = await sitesWorld(t, { helper: { schedule: (fn) => { tick = fn; return { unref() {} }; } } });
  const session = agentSessions.createStore({ dir: w.state }).create({ name: "t" }).id;
  const runs = path.join(w.home, "runs");
  writeFile(path.join(runs, "latest"), "report.html", PAGE);
  const made = w.helper.reviews.create({ target_path: path.join(runs, "latest", "report.html"), agent_session_id: session, origins: ["null"] });
  const other = writeFile(path.join(w.home, "other"), "other.html", PAGE);
  const first = w.helper.sites.bind({ root: fs.realpathSync(path.join(runs, "latest")), mode: "folder", entry: "report.html" });
  assert.equal(answers(await getPage(w, first.name, "/report.html")), made.id);
  for (let i = 0; i < reviewFiles.TICK_REVIEWS; i += 1) w.helper.reviews.create({ id: "r" + i, target_path: other, agent_session_id: session, origins: ["null"] });

  fs.renameSync(path.join(runs, "latest"), path.join(runs, "monday"));
  fs.symlinkSync("monday", path.join(runs, "latest"));
  const byHand = path.join(w.state, "reviews", "r0", "meta.json");
  const page = writeFile(path.join(w.home, "third"), "third.html", PAGE);
  fs.writeFileSync(byHand, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(byHand, "utf8")), { target_path: page, target_paths: [page] })));
  await tick();
  await tick();
  const monday = w.helper.sites.bind({ root: fs.realpathSync(path.join(runs, "monday")), mode: "folder", entry: "report.html" });
  const third = w.helper.sites.bind({ root: fs.realpathSync(path.dirname(page)), mode: "folder", entry: "third.html" });
  assert.equal(answers(await getPage(w, monday.name, "/report.html")), made.id);
  assert.equal(answers(await getPage(w, third.name, "/third.html")), "r0");
});
