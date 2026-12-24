#!/usr/bin/env node
/*
 * read-when: Changing how the layer bundle or the Library page's file is built, or when check:layer says a committed bundle is out of date.
 */

// Builds the two files the browser loads, with esbuild:
//
//   dist/lahe-layer.js    the review layer, from src/browser/review-layer/main.ts
//   dist/lahe-library.js  the Library page, from src/browser/library-page/main.ts
//
// This is DEVELOPMENT TOOLING, not a runtime dependency (D1: one file in the
// page, one process beside it). A user clones the repo and adds the built file
// to a page; they never run this. That is only true because both files are
// COMMITTED, so the gate checks they are current rather than trusting a
// developer to remember.
//
// BUILDERS NEVER COMMIT dist/. A builder may rebuild it locally to run a
// browser test and must not stage it; the orchestrator rebuilds and commits it
// once at each checkpoint.
//
//   node scripts/build-layer.js          write both files
//   node scripts/build-layer.js --check  exit non-zero if either is out of date
//
// Browser tests build the same bundles in memory through buildAll(), so they
// always test the source in their worktree. A test that reads inside the layer
// gets a file built by bundle() from test/support/layer/layer-tools.ts, which is
// the same entry plus names for the tests (test/browser/support/bundles.js).
//
// How a file is put together:
//
// - One TypeScript entry. Its imports say what is in the file and in which
//   order; nothing is registered, and nothing is left out.
// - The version is the package version plus a hash of the file's own code, so a
//   rebuild with no change is byte-identical and the check does not churn. The
//   hash cannot be known before the build, so the code is built with a
//   placeholder where it reads LAHE_BUILD (boot/build-version.ts), hashed, and
//   the placeholder is then replaced. In Node nothing defines LAHE_BUILD, and
//   the version is 0.0.0-dev.
// - A second copy of the layer on one page does nothing. That is main.ts's own
//   rule (boot/one-copy.ts), so no guard is written around the code here. It
//   holds only while a module that is merely loaded changes nothing outside
//   itself; test/unit/build_layer_one_copy.test.js runs the real file twice.
// - A fixed target and no source maps. esbuild is pinned to an exact version
//   in package.json, because the check compares bytes and esbuild promises
//   nothing about identical output across versions.

"use strict";

var fs = require("node:fs");
var path = require("node:path");
var crypto = require("node:crypto");
var esbuild = require("esbuild");

var manifest = require("../src/shared/manifest.js");
var pkg = require("../package.json");

var ROOT = path.join(__dirname, "..");

// The oldest browsers the layer supports already run ES2022: the floor is the
// CSS Custom Highlight API (Chrome and Edge 105, Safari 17.2, Firefox 140).
// A module is lowered only if it uses something newer.
var TARGET = "es2022";

var VERSION_PLACEHOLDER = "@@LAHE_BUILD_HASH@@";

var BUNDLES = [
  {
    output: manifest.BUNDLE_OUTPUT,
    title: "live-agentic-html-editor review layer",
    entry: manifest.builtFiles()[0].path
  },
  {
    output: manifest.LIBRARY_OUTPUT,
    title: "live-agentic-html-editor Library page",
    entry: manifest.libraryFiles()[0].path
  }
];

function banner(title, version, entry) {
  return [
    "/*",
    " * " + title,
    " * version " + version,
    " *",
    " * GENERATED FILE. Do not edit. Edit the sources under src/ and run",
    " *   npm run build:layer",
    " *",
    " * Bundled by esbuild from " + entry + ".",
    " */"
  ].join("\n") + "\n";
}

function describe(messages) {
  return messages
    .map(function (message) {
      var where = message.location ? message.location.file + ":" + message.location.line + ": " : "";
      return where + message.text;
    })
    .join("\n");
}

/**
 * One file, in memory.
 *
 * @param {{root: string, entry: string, title: string}} options `entry` is
 *   relative to root
 * @returns {Promise<string>} the file's contents
 */
async function bundle(options) {
  var result = await esbuild.build({
    absWorkingDir: options.root,
    entryPoints: [options.entry],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: TARGET,
    define: { LAHE_BUILD: JSON.stringify(VERSION_PLACEHOLDER) },
    sourcemap: false,
    legalComments: "none",
    logLevel: "silent"
  });
  if (result.warnings.length > 0) {
    throw new Error("esbuild warned while building " + options.title + ":\n" + describe(result.warnings));
  }

  var code = result.outputFiles[0].text;
  var hash = crypto.createHash("sha256").update(code, "utf8").digest("hex").slice(0, 12);
  var version = pkg.version + "+" + hash;
  return banner(options.title, version, options.entry) + code.replaceAll(VERSION_PLACEHOLDER, version);
}

/**
 * Both browser files for this checkout, in memory.
 *
 * @returns {Promise<Array<{output: string, contents: string}>>}
 *   `output` is the path under the repo root the file is written to
 */
async function buildAll() {
  var built = [];
  for (var i = 0; i < BUNDLES.length; i += 1) {
    var spec = BUNDLES[i];
    built.push({ output: spec.output, contents: await bundle({ root: ROOT, entry: spec.entry, title: spec.title }) });
  }
  return built;
}

// esbuild runs a helper process for its JavaScript API. It does not keep Node
// alive, but a long-lived caller (a test worker) stops it when done.
function stop() {
  return esbuild.stop();
}

async function main() {
  var check = process.argv.indexOf("--check") !== -1;
  var built = await buildAll();
  var planned = manifest.plannedFiles().length;

  if (check) {
    var stale = built.filter(function (file) {
      var full = path.join(ROOT, file.output);
      if (!fs.existsSync(full)) {
        process.stderr.write("bundle is missing: " + file.output + "\nRun: npm run build:layer\n");
        return true;
      }
      if (fs.readFileSync(full, "utf8") !== file.contents) {
        process.stderr.write(
          "bundle is out of date: " +
            file.output +
            "\nThe committed artifact is what the helper serves and setup copies into a host app, so it has to be current.\nRun: npm run build:layer\n"
        );
        return true;
      }
      return false;
    });
    if (stale.length > 0) {
      process.exitCode = 1;
      return;
    }
    built.forEach(function (file) {
      process.stdout.write(file.output + " is current\n");
    });
    process.stdout.write(planned + " files still planned\n");
    return;
  }

  built.forEach(function (file) {
    var full = path.join(ROOT, file.output);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, file.contents, "utf8");
    process.stdout.write("wrote " + file.output + " (" + Buffer.byteLength(file.contents, "utf8") + " bytes)\n");
  });
  process.stdout.write(planned + " files still planned\n");
}

module.exports = {
  TARGET: TARGET,
  bundle: bundle,
  buildAll: buildAll,
  stop: stop
};

if (require.main === module) {
  main()
    .catch(function (err) {
      process.stderr.write((err && err.message ? err.message : String(err)) + "\n");
      process.exitCode = 1;
    })
    .then(stop);
}
