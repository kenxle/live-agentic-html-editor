// read-when: Changing what calls the menu bar rebuild tick from the helper, or when this test fails; the menu bar module's own tests are in test/unit/server/menu-bar/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("the helper's 15-second beat runs menubar.tick for an always-on helper only", async (t) => {
  // The check reads install.json before anything else, on a Mac, and only then.
  const service = require("../../src/service/index.js");
  const own = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => Object.defineProperty(process, "platform", own));
  const ticked = [];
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
    const reads = t.mock.method(fs, "readFileSync");
    Object.defineProperty(process, "platform", Object.assign({}, own, { value: "darwin" }));
    await beat();
    await beat();
    Object.defineProperty(process, "platform", own);
    reads.mock.calls.map((call) => String(call.arguments[0])).filter((file) => file.endsWith("install.json"))
      .forEach((file) => ticked.push(path.dirname(file)));
    reads.mock.restore();
  }
  assert.deepEqual(ticked, [dirs[true], dirs[true]], "two beats of the always-on helper tick; the on-demand helper's never do");
});

// --- Task 3.4's module half: what status prints ---------------------------------
