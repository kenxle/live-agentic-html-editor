/*
 * read-when: Changing what the helper does every 15 seconds, or when one of those steps stopped and never ran again.
 */

// The helper's 15-second beat has four steps: the sweep of the Library's idle
// sessions, the look at the reviews again, the look at service.json, and the
// check of the menu bar icon. This runs the beat of a real helper. How a step
// that fails is kept from the others is in server/system/beat.test.ts.

"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const reviewFiles = require("../../src/server/store/review-files.ts");
const service = require("../../src/server/main.ts");
const stateDirModule = require("../../src/server/store/state-dir.ts");
const { tempRoot } = require("../helpers/sites_world.js");

test("a real helper's beat runs its four steps, and one that throws or rejects costs only itself", async (t) => {
  const root = tempRoot("lahe-beat-");
  const dir = path.join(root, "state");
  let beat = null;
  let broken = null;
  const helper = await service.serve({
    port: 0, pagesPort: 0, stateDir: dir, sitesHome: root, quiet: true, alwaysOn: true, reviews: ["r_one"],
    schedule: (run, everyMs) => { beat = run; assert.equal(everyMs, 15000); },
    now: () => { if (broken === "sweep") throw new Error("no clock today"); return Date.now(); }
  });
  t.after(() => helper.close());
  // Somebody has asked for the reviews, so there is one to look at again.
  reviewFiles.read(dir);
  const readyFile = stateDirModule.readyPath(dir);
  const whole = fs.readFileSync(readyFile, "utf8");
  const said = (text) => fs.readFileSync(stateDirModule.helperLogPath(dir), "utf8").split("\n").filter((line) => line.includes(text)).length;

  /** One beat, and which steps it reached: what each of them does to the disk. */
  async function steps() {
    fs.writeFileSync(readyFile, "{");
    const own = Object.getOwnPropertyDescriptor(process, "platform");
    Object.defineProperty(process, "platform", Object.assign({}, own, { value: "darwin" }));
    const looks = t.mock.method(fs, "statSync");
    const reads = t.mock.method(fs, "readFileSync");
    const turn = broken === "reviews" ? t.mock.method(globalThis, "setImmediate", () => { throw new Error("no turn today"); }) : null;
    try {
      await beat();
    } finally {
      Object.defineProperty(process, "platform", own);
      [looks, reads, turn].forEach((one) => one && one.mock.restore());
    }
    const touched = (mock, name) => mock.mock.calls.some((call) => String(call.arguments[0]).endsWith(name));
    return {
      reviews: touched(looks, path.join("r_one", "meta.json")),
      ready: fs.readFileSync(readyFile, "utf8") === whole,
      icon: touched(reads, "install.json")
    };
  }

  const all = { reviews: true, ready: true, icon: true };
  assert.deepEqual(await steps(), all);
  assert.equal(said("failed"), 0);
  broken = "sweep";
  assert.deepEqual(await steps(), all);
  assert.deepEqual(await steps(), all);
  assert.equal(said("Library sweep failed: no clock today"), 1);
  broken = "reviews";
  assert.deepEqual(await steps(), all);
  assert.equal(said("the look at the reviews again failed: no turn today"), 1);
  broken = null;
  assert.deepEqual(await steps(), all);
});
