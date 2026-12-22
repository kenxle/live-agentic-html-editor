// read-when: The unit gate says a browser spec does not load, or you change how Playwright loads the source.
//
// The browser suite does not run on GitHub or in a builder's gate, and
// Playwright loads the source its own way. A module Node takes and Playwright
// does not would stop every spec and show in neither. This only loads the
// specs: it opens no browser and starts no helper.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const CLI = require.resolve("@playwright/test/cli");

test("every browser spec loads", async () => {
  const run = await new Promise((resolve) => {
    execFile(process.execPath, [CLI, "test", "--list"], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, said: stderr + stdout }));
  });
  assert.equal(run.code, 0, run.said.split("\n").slice(0, 40).join("\n"));
  assert.match(run.said, /Total: \d+ tests in \d+ files/);
});
