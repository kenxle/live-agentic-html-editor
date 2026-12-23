/*
read-when: Running a real lahe command in a test with a build file missing, or changing what a preload changes for it.
*/

// Preloaded into a `lahe` process with NODE_OPTIONS=--require. A test cannot
// take the built layer out of dist/ while other tests serve it, so this names a
// file that is not there. Everything else in the process is the real thing.
//
// LAHE_TEST_LAYER_FILE   where the layer is looked for, from the clone's root

"use strict";

const path = require("node:path");

const SRC = path.join(__dirname, "..", "..", "src");

if (process.env.LAHE_TEST_LAYER_FILE) {
  require(path.join(SRC, "shared", "manifest.js")).BUNDLE_OUTPUT = process.env.LAHE_TEST_LAYER_FILE;
}
