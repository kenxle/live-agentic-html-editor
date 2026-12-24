/*
read-when: Running a real lahe command in a test with the built layer missing, with shorter waits or with a stop that never ends, or changing what a preload changes for it.
*/

// Preloaded into a `lahe` process with NODE_OPTIONS=--require. A test cannot
// take the built layer out of dist/ while other tests serve it, so this makes
// reading it fail the way a missing file does. A test of a silent helper would wait 12 seconds for
// each command, so this shortens the waits. Everything else is the real thing.
//
// LAHE_TEST_NO_LAYER     the built layer is not there
// LAHE_TEST_ENDLESS_STOP a port that is closed never says so, and each one that
//                        is asked to close is a line "closing" on stdout
// LAHE_TEST_ASK_LIMITS   "<one try>,<all tries>" in milliseconds, for a request
//                        a command makes to the helper

"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "..", "src");

if (process.env.LAHE_TEST_NO_LAYER) {
  const layer = path.join(SRC, "..", "dist", "lahe-layer.js");
  const read = fs.readFileSync;
  fs.readFileSync = function (file, options) {
    if (file === layer) throw Object.assign(new Error("ENOENT: no such file or directory, open '" + layer + "'"), { code: "ENOENT" });
    return read.call(fs, file, options);
  };
}

if (process.env.LAHE_TEST_ENDLESS_STOP) {
  http.Server.prototype.close = function () {
    process.stdout.write("closing\n");
    return this;
  };
}

if (process.env.LAHE_TEST_ASK_LIMITS) {
  const [tryMs, totalMs] = process.env.LAHE_TEST_ASK_LIMITS.split(",").map(Number);
  Object.assign(require(path.join(SRC, "cli", "server", "ask-server.ts")).LIMITS || {}, { tryMs, totalMs });
}
