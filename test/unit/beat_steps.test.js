/*
 * read-when: Changing what the helper does every 15 seconds, or when one of those steps stopped and never ran again.
 */

// The helper's 15-second beat has three steps: the sweep of the Library's idle
// sessions, the look at the reviews again, and the check of the menu bar icon.
// One that throws, at once or later, must cost only itself. A throw once left a
// flag up, and no step ran again until the helper was restarted.

"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const catalogActions = require("../../src/service/catalog_actions.js");
const menubar = require("../../src/service/menubar.js");
const reviewFiles = require("../../src/service/review_files.js");
const service = require("../../src/service/index.js");
const stateDirModule = require("../../src/service/state_dir.js");
const { pollUntil } = require("../helpers/poll.js");
const { tempRoot } = require("../helpers/sites_world.js");

const STEPS = ["sweep", "reviews", "icon"];

/** An always-on helper whose steps are stand-ins that count, and fail as `fail` says. */
async function world(t) {
  const ran = { sweep: 0, reviews: 0, icon: 0 };
  const fail = {};
  const step = (name) => () => {
    ran[name] += 1;
    return fail[name] ? fail[name]() : Promise.resolve();
  };
  t.mock.method(reviewFiles, "tick", step("reviews"));
  t.mock.method(menubar, "tick", step("icon"));
  const create = catalogActions.createCatalogActions;
  t.mock.method(catalogActions, "createCatalogActions", (options) =>
    Object.assign({}, create(options), { sweepLibrarySessions: step("sweep") }));
  const root = tempRoot("lahe-beat-");
  let beat = null;
  const helper = await service.serve({
    port: 0, pagesPort: 0, stateDir: path.join(root, "state"), sitesHome: root, quiet: true, alwaysOn: true,
    schedule: (fn) => { beat = fn; return null; }
  });
  t.after(() => helper.close());
  return {
    ran, fail,
    beat: () => beat(),
    said: (text) => fs.readFileSync(stateDirModule.helperLogPath(helper.dir), "utf8").split("\n").filter((line) => line.includes(text)).length
  };
}

STEPS.forEach((name) => {
  [
    ["throws", (text) => { throw new Error(text); }],
    ["is rejected", (text) => Promise.reject(new Error(text))]
  ].forEach(([how, failing]) => {
    test("a beat whose " + name + " step " + how + " runs the others, and the next beat runs all of them", async (t) => {
      const w = await world(t);
      w.fail[name] = () => failing("no file handles");
      await w.beat();
      assert.deepEqual(w.ran, { sweep: 1, reviews: 1, icon: 1 });
      await w.beat();
      assert.deepEqual(w.ran, { sweep: 2, reviews: 2, icon: 2 });
      assert.equal(w.said("no file handles"), 1, "one log line for one reason");
      w.fail[name] = () => failing("the disk is full");
      await w.beat();
      assert.equal(w.said("the disk is full"), 1, "and one for another");
      w.fail[name] = null;
      await w.beat();
      assert.deepEqual(w.ran, { sweep: 4, reviews: 4, icon: 4 });
    });
  });
});

test("while a beat runs, the next one is left out", async (t) => {
  const w = await world(t);
  let finish = null;
  w.fail.reviews = () => new Promise((resolve) => { finish = resolve; });
  const slow = w.beat();
  await pollUntil(() => finish, { message: "the first beat to reach its second step" });
  await w.beat();
  assert.equal(w.ran.sweep, 1);
  w.fail.reviews = null;
  finish();
  await slow;
  await w.beat();
  assert.deepEqual(w.ran, { sweep: 2, reviews: 2, icon: 2 });
});
