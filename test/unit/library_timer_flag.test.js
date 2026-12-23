// read-when: Changing the server's 15-second timer (src/service/index.js), or when this test fails.

// The timer runs one step after another under one "running" flag. A step that
// fails must not leave the flag up, or the sweep, the held reviews' tick and the
// menu bar check all stop until the server is restarted.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const service = require("../../src/service/index.js");
const reviewFiles = require("../../src/service/review_files.js");

for (const [label, failing] of [
  ["rejects", () => Promise.reject(new Error("tick broke"))],
  ["throws", () => {
    throw new Error("tick broke");
  }]
]) {
  test("a tick that " + label + " leaves the next tick running", async (t) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-timer-")));
    const ticks = [];
    const helper = await service.serve({
      port: 0,
      pagesPort: 0,
      stateDir: dir,
      quiet: true,
      schedule: (fn) => {
        ticks.push(fn);
        return { unref() {} };
      }
    });
    t.after(() => helper.close());
    const real = reviewFiles.tick;
    t.after(() => {
      reviewFiles.tick = real;
    });
    let ran = 0;
    reviewFiles.tick = () => {
      ran += 1;
      return failing();
    };
    await ticks[0]();
    await ticks[0]();
    assert.equal(ran, 2);
  });
}
