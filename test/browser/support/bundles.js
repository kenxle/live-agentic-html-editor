/*
read-when: Writing or debugging a spec that loads the review layer or the Library page script straight into a page, without a helper serving dist/.
*/

// The browser bundles, built in memory from this worktree's source.
//
// Builders never commit dist/, so a spec that read dist/ would test whoever
// last ran the build script rather than the source in front of it. These come
// from scripts/build-layer.js's own buildAll(), so they are the same bytes
// npm run build:layer would write: the same entry, the same version stamp.
//
// THREE FILES, and which one a spec wants:
//
//   layerBundle()    the shipped file. withLayer and a real server serve it. It
//                    puts only `version` and `layer` on window.LAHE; what a
//                    running copy does is on window.__lahe.handle.
//   toolsBundle()    the same entry, plus the inner names a spec reads
//                    (test/support/layer/layer-tools.ts). For page.addScriptTag,
//                    and what startStaticServer answers at /dist/lahe-layer.js.
//   libraryBundle()  the Library page's file.
//
// One build of each per Playwright worker, shared by every spec in it. esbuild's
// helper process is stopped once a build is done, so nothing is left running.

"use strict";

const build = require("../../../scripts/build-layer.js");
const manifest = require("../../../src/shared/manifest.js");
const path = require("node:path");

// One build at a time, because the end of each stops the process they share.
let line = Promise.resolve();

/** Runs `make` once and keeps the answer; a build that failed is tried again. */
function once(make) {
  let made = null;
  return function () {
    if (!made) {
      made = line.then(make).finally(build.stop);
      line = made.catch(function () {
        made = null;
      });
    }
    return made;
  };
}

const buildOnce = once(build.buildAll);

async function contentsOf(output) {
  const outputs = await buildOnce();
  const file = outputs.find(function (candidate) {
    return candidate.output === output;
  });
  if (!file) throw new Error("bundles: the build wrote no " + output);
  return file.contents;
}

/** dist/lahe-layer.js as this worktree's source builds it. */
function layerBundle() {
  return contentsOf(manifest.BUNDLE_OUTPUT);
}

/** dist/lahe-library.js as this worktree's source builds it. */
function libraryBundle() {
  return contentsOf(manifest.LIBRARY_OUTPUT);
}

/** The layer with the inner names the specs read on window.LAHE. */
const toolsBundle = once(function () {
  return build.bundle({
    root: path.join(__dirname, "..", "..", ".."),
    entry: "test/support/layer/layer-tools.ts",
    title: "live-agentic-html-editor review layer, with names for the tests"
  });
});

module.exports = { layerBundle, libraryBundle, toolsBundle };
