// read-when: Changing what calls the menu bar rebuild tick from the helper, or when this test fails; the menu bar module's own tests are in test/unit/server/menu-bar/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const menubar = require("../../src/service/menubar.js");

test("the helper's 15-second beat runs menubar.tick for an always-on helper only", async (t) => {
  // src/service/index.js calls the module's tick on its one timer; a stand-in
  // records the calls, and `schedule` hands the test the timer's callback.
  const service = require("../../src/service/index.js");
  const real = menubar.tick;
  const ticked = [];
  menubar.tick = (env) => { ticked.push(env.stateDir); return Promise.resolve({ rebuilt: false, reason: "test" }); };
  t.after(() => { menubar.tick = real; });
  const dirs = {};
  for (const alwaysOn of [false, true]) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-menubar-beat-")));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "home"));
    let beat = null;
    const helper = await service.serve({
      port: 0, stateDir: path.join(root, "state"), quiet: true, pagesPort: 0, sitesHome: path.join(root, "home"), alwaysOn: alwaysOn,
      schedule: (fn) => { beat = fn; return null; }
    });
    t.after(() => helper.close());
    dirs[alwaysOn] = helper.dir;
    assert.equal(typeof beat, "function", "the helper scheduled its beat");
    await beat();
    await beat();
  }
  assert.deepEqual(ticked, [dirs[true], dirs[true]], "two beats of the always-on helper tick; the on-demand helper's never do");
});

// --- Task 3.4's module half: what status prints ---------------------------------
