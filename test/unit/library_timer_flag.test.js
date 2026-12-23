// read-when: Changing the server's 15-second timer (src/server/system/beat.ts), or when this test fails.

// The timer leaves a beat out while one is running. A step that fails must not
// leave it looking as if one were, or the sweep, the held reviews' tick and the
// menu bar check all stop until the server is restarted.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const service = require("../../src/service/index.js");

for (const [label, breakIn] of [
  // The look at the reviews gives its turn away, and that is where it fails.
  ["rejects", (t, ran) => t.mock.method(globalThis, "setImmediate", () => { ran(); throw new Error("tick broke"); })],
  // The sweep asks what time it is before anything else.
  ["throws", (t, ran, clock) => { clock.read = () => { ran(); throw new Error("tick broke"); }; }]
]) {
  test("a tick that " + label + " leaves the next tick running", async (t) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-timer-")));
    const ticks = [];
    const clock = { read: () => Date.now() };
    const helper = await service.serve({
      port: 0,
      pagesPort: 0,
      stateDir: dir,
      quiet: true,
      now: () => clock.read(),
      schedule: (fn) => {
        ticks.push(fn);
        return { unref() {} };
      }
    });
    t.after(() => helper.close());
    let ran = 0;
    const broken = breakIn(t, () => { ran += 1; }, clock);
    await ticks[0]();
    await ticks[0]();
    if (broken) broken.mock.restore();
    clock.read = () => Date.now();
    assert.equal(ran, 2);
  });
}
