// read-when: Changing how `startHelper` in session.js reports a port that something else holds, or when its tests fail.

// `startHelper` in session.js starts the helper and waits for it to answer. A
// port that a program which is not a helper holds is named at once. Before,
// the command started a helper that could not have the port.
//
// The port is held by a plain HTTP server that answers 500. t.after stops a
// helper by its state folder's pid regardless.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const sessionCommand = require("../../src/cli/commands/session.js");

test("a port that something else holds is named at once, and nothing is started for it", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-session-start-exit-"));
  const holder = http.createServer((req, res) => { res.statusCode = 500; res.end(); });
  await new Promise((resolve) => holder.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { holder.close(resolve); holder.closeAllConnections(); }));
  t.after(async () => { await sessionCommand.stopVerifiedHelper(dir); });
  const port = holder.address().port;

  const began = Date.now();
  await assert.rejects(sessionCommand.startHelper(dir, port), {
    message: "port " + port + " is taken by something that is not a lahe helper. Free it, or use --port <n>"
  });
  assert.ok(Date.now() - began < 10000, "said at once, not at the end of a wait");
});
