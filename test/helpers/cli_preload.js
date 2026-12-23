/*
read-when: Running a real lahe command in a test with a build file missing or with shorter waits, or changing what a preload changes for it.
*/

// Preloaded into a `lahe` process with NODE_OPTIONS=--require. A test cannot
// take the built layer out of dist/ while other tests serve it, so this names a
// file that is not there. A test of a silent helper would wait 12 seconds for
// each command, so this shortens the waits. Everything else is the real thing.
//
// LAHE_TEST_LAYER_FILE   where the layer is looked for, from the clone's root
// LAHE_TEST_ASK_LIMITS   "<one try>,<all tries>" in milliseconds, for a request
//                        a command makes to the helper

"use strict";

const path = require("node:path");

const SRC = path.join(__dirname, "..", "..", "src");

if (process.env.LAHE_TEST_LAYER_FILE) {
  require(path.join(SRC, "shared", "manifest.js")).BUNDLE_OUTPUT = process.env.LAHE_TEST_LAYER_FILE;
}

if (process.env.LAHE_TEST_ASK_LIMITS) {
  const [tryMs, totalMs] = process.env.LAHE_TEST_ASK_LIMITS.split(",").map(Number);
  Object.assign(require(path.join(SRC, "cli", "ask_helper.js")).LIMITS || {}, { tryMs, totalMs });
}
