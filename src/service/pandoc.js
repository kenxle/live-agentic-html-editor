/*
 * read-when: Changing how pandoc renders Markdown, or when a page shows fenced divs as plain text.
 */

// Pandoc, when the machine has it, renders Markdown for review.
//
// WHY PANDOC. The feature-forge and research-report builds turn Markdown into
// HTML with pandoc, and their docs lean on pandoc syntax: fenced divs
// (`::: callout-req`), nested fences, the `{.class}` attribute form. marked
// cannot read those, so a doc that renders as panels in the build printed its
// fences as text in LAHE. Rendering with the same tool means the two never
// disagree about syntax (docs/features/20261017.02_pandoc_render).
//
// A SYSTEM DEPENDENCY, NOT AN NPM ONE. Ken overrode the zero-dependency rule
// for pandoc on 2026-10-17, and only in this shape: nothing is installed, and a
// machine without pandoc still renders every page with the vendored marked.
// This module answers one question per render, "did pandoc produce HTML?", and
// markdown.js falls back when the answer is no.
//
// THE CALL. One process per distinct Markdown text: an argument array, no
// shell, the Markdown on stdin, a timeout and an output cap, and --sandbox so
// pandoc reads nothing but its own filter. The binary is resolved to an
// absolute path once per process and its version checked against a floor.
//
// TWO WAYS TO WAIT. The CLI runs pandoc and waits for it. The helper is one
// process every open page and every agent shares, so it never waits: it passes
// `background`, and a render that is not ready throws an error with
// `pending: true` and `ready`, a promise that settles when it is worth asking
// again. The synchronous code between a request and pandoc stays synchronous,
// and only the few callers that can wait or do without catch the error.
//
// SLOW IS NOT FAILED. pandoc takes many seconds on a loaded machine. Running
// out of time says nothing about the text or the installed pandoc, so it is
// not an answer: the caller gets the pending error with `stalled: true` and not
// a marked page. Only a text that ran out of time MAX_TRIES times is drawn plain,
// so that it can be read at all. A real failure (a non-zero exit, a document too large)
// is an answer, and is kept.

"use strict";

var crypto = require("node:crypto");
var childProcess = require("node:child_process");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

var FILTER = path.join(__dirname, "lahe_render.lua");
// gfm plus fenced divs, as the feature-forge build reads it, minus the
// extensions that would change the words on the page from what marked shows:
// heading ids (pandoc's would not match marked's; markdown.js writes the same
// GitHub-style ids on both engines' headings instead), YAML metadata (a later --- block
// would vanish; the real frontmatter is already stripped), and dollar math
// ($HOME/$PATH would turn italic). Emoji, alerts and footnotes stay, as in the
// builds. Naming an extension a pandoc does not know is a hard error, so the
// names are checked against --list-extensions when pandoc is first found.
var EXTENSIONS_ON = ["fenced_divs"];
var EXTENSIONS_OFF = ["gfm_auto_identifiers", "yaml_metadata_block", "tex_math_dollars", "tex_math_gfm"];
var FROM = "gfm" + EXTENSIONS_ON.map(function (e) { return "+" + e; }).join("") +
  EXTENSIONS_OFF.map(function (e) { return "-" + e; }).join("");
var MIN_MAJOR = 3;
// A missing pandoc is looked for again after this long, so installing it does
// not need a helper restart. A found one is kept for the life of the process.
var RECHECK_MS = 60000;
// The helper inherits PATH from whichever agent shell started it, which may
// not include Homebrew's folder.
var EXTRA_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];
// Only to stop a runaway. A long report renders in well under a second on a
// quiet machine and has taken many on a loaded one.
var TIMEOUT_MS = 120000;
// A lahe command asks for up to three things in a row (two version questions
// and a render), and a background caller gives the whole command a minute. So it
// says pandoc is slow while somebody is still there to hear it.
var COMMAND_TIMEOUT_MS = 15000;
// After a runaway, the helper leaves that text alone this long, so a document
// pandoc never finishes does not keep a processor busy while its page is open.
var REST_MS = 60000;
// After this many tries at one text it is drawn plain, so the document can be
// read. pandoc gets another try after RETRY_MS, in case the machine was at fault.
var MAX_TRIES = 3;
var RETRY_MS = 30 * 60000;
// How many pandoc processes the helper runs at once. The rest wait their turn,
// so a burst of changed documents does not add to the load that made it slow.
var MAX_RUNNING = 2;
// The machine had no room to start a process. As much about load as a timeout.
var NO_ROOM = ["ETIMEDOUT", "EAGAIN", "EMFILE", "ENFILE", "ENOMEM"];
// Node's default spawnSync buffer is 1 MB, which a long report's HTML can pass.
var MAX_OUTPUT = 32 * 1024 * 1024;
var MAX_INPUT = 8 * 1024 * 1024;
var CACHE_MAX = 64;

// --sandbox limits what pandoc's readers and writers open; it does not limit
// Lua. A data directory's init.lua runs on every call, so pandoc is pointed at
// a data directory that does not exist (a test keeps it that way), and the
// filter itself never touches io, os, pandoc.pipe or the mediabag (a test
// greps for them).
var NO_DATA_DIR = path.join(__dirname, "pandoc-data-dir-deliberately-absent");

// Stamped by the filter on every link it wrote. Raw HTML can carry a
// data-lahe-link attribute too, so markdown.js only trusts this value, which
// no document can know in advance. Fixed for the life of the process, so the
// output cache stays valid.
var NONCE = crypto.randomBytes(16).toString("hex");

// LAHE_MARKDOWN_ENGINE=marked forces the fallback. The unit suite sets it so
// its expected strings do not depend on whether the machine has pandoc, and a
// user can set it to get the old renderer back. LAHE_PANDOC names the binary
// outright when it is not on PATH, or is "none" to act as if pandoc were not
// installed; it is the user's own environment. Both are read on every call
// (LAHE_PANDOC whenever pandoc is looked for).
function forcedMarked() {
  return String(process.env.LAHE_MARKDOWN_ENGINE || "").toLowerCase() === "marked";
}

var located = null;   // { path, version } or { path: null, reason, at }
var cache = new Map();   // text key -> its outcome, or { restUntil } after a runaway

// The helper's renders in flight.
var probing = null;          // the version check under way, a promise
var probeRestUntil = 0;
var jobs = new Map();        // text key -> promise: one render however many ask
var jobOf = new Map();       // page -> its promise: a page saved again while it waits asks once more, not once a save
var tries = new Map();       // text -> how many times pandoc has run out of time on it
var running = new Set();     // child processes
var waiting = [];            // starts that have no place yet

/** "Not yet." See TWO WAYS TO WAIT above. `stalled` when it ran out of time. */
function notYet(ready, stalled) {
  return Object.assign(new Error(stalled ? "pandoc did not finish in time, which a heavily loaded machine can cause; try again" : "pandoc is still running"),
    { pending: true, stalled: stalled === true, ready: ready });
}

function ranOut(result) {
  if (result.error) return NO_ROOM.indexOf(result.error.code) !== -1;
  return stoppedFromOutside(result.signal);
}

/** The system kills processes when it is short of memory. That is load too. */
function stoppedFromOutside(signal) {
  return signal === "SIGKILL" || signal === "SIGTERM";
}

/** Resolves when `promise` does or after `ms`, whichever is first. */
function within(promise, ms) {
  var timer = null;
  return Promise.race([
    promise,
    new Promise(function (resolve) { timer = setTimeout(resolve, ms); })
  ]).then(function () { clearTimeout(timer); });
}

/** Whether the helper has anything running or waiting to run. */
function busy() {
  return probing !== null || jobs.size > 0;
}

/** Resolves when everything asked for so far is done, or after `ms`. */
function settled(ms) {
  return within(Promise.all(Array.from(jobs.values()).concat(probing || [])), ms);
}

function startNext() {
  while (running.size < MAX_RUNNING && waiting.length) waiting.shift()();
}

/** spawnSync's result shape, from a process the helper does not wait for. */
function runLater(file, args, options) {
  return new Promise(function (resolve) {
    waiting.push(function () {
      var stdinError = null;
      var child;
      try {
        child = childProcess.execFile(file, args, options, function (err, stdout, stderr) {
          running.delete(child);
          startNext();
          resolve({
            error: errorOf(err) || stdinError,
            status: err ? (typeof err.code === "number" ? err.code : null) : 0,
            signal: err ? err.signal : null,
            stdout: stdout,
            stderr: stderr
          });
        });
      } catch (err) {
        return resolve({ error: err, status: null });
      }
      running.add(child);
      // The write can fail because pandoc stopped reading; outcomeOf judges it.
      if (child.stdin) child.stdin.on("error", function (err) { stdinError = err; }).end(options.input || "");
    });
    startNext();
  });
}

// execFile hands back one error for everything. An exit code is not an error
// here, and a process it killed with no code of its own ran out of time.
function errorOf(err) {
  if (!err || typeof err.code === "number") return null;
  if (err.code) return err;
  return err.killed || stoppedFromOutside(err.signal) ? { code: "ETIMEDOUT" } : null;
}

// A helper that exits takes its renders with it: nothing else would ever stop
// a runaway once the timer that should have is gone.
process.on("exit", function () {
  running.forEach(function (child) { child.kill("SIGKILL"); });
});

function executable(file) {
  try {
    var stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    if (process.platform === "win32") return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch (err) {
    return false;
  }
}

/** The absolute path of the first `pandoc` on PATH or in EXTRA_DIRS, or null. */
function onPath() {
  var names = process.platform === "win32" ? ["pandoc.exe"] : ["pandoc"];
  var dirs = String(process.env.PATH || "").split(path.delimiter).concat(process.platform === "win32" ? [] : EXTRA_DIRS);
  for (var i = 0; i < dirs.length; i += 1) {
    // An empty entry or a relative one would resolve against whatever the
    // helper's working directory happens to be; only absolute folders count.
    if (!dirs[i] || !path.isAbsolute(dirs[i])) continue;
    for (var j = 0; j < names.length; j += 1) {
      var candidate = path.join(dirs[i], names[j]);
      if (executable(candidate)) return candidate;
    }
  }
  return null;
}

function parseVersion(text) {
  var match = /^pandoc(?:\.exe)?\s+(\d+)\.(\d+)(?:\.(\d+))?/m.exec(String(text || ""));
  return match ? { major: Number(match[1]), minor: Number(match[2]), text: match[0].replace(/^pandoc(?:\.exe)?\s+/, "") } : null;
}

var PROBES = [["--version"], ["--list-extensions=gfm"]];

function processOptions(timeoutMs, input) {
  return {
    input: input,
    encoding: "utf8",
    shell: false,
    cwd: os.tmpdir(),
    env: childEnv(),
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    maxBuffer: MAX_OUTPUT,
    windowsHide: true
  };
}

/** True when every extension FROM names is one this pandoc knows for gfm. */
function knowsExtensions(listed) {
  if (listed.status !== 0) return false;
  var known = {};
  String(listed.stdout).split(/\r?\n/).forEach(function (line) {
    var name = line.trim().replace(/^[+-]/, "");
    if (name) known[name] = true;
  });
  return EXTENSIONS_ON.concat(EXTENSIONS_OFF).every(function (name) { return known[name] === true; });
}

/**
 * Where pandoc is and which version. A found pandoc is kept for the process;
 * a missing or unusable one is looked for again after RECHECK_MS. Throws "not
 * yet" while the helper is still asking it (options.background), and in either
 * process when it did not answer in time.
 *
 * @param {{background?: string|null, timeoutMs?: number, restMs?: number}} [options]
 * @returns {{path: string|null, version?: string, reason?: string, detail?: string}}
 */
function locate(options) {
  var opts = options || {};
  if (located && (located.path || Date.now() - located.at < RECHECK_MS)) return located;
  var configured = process.env.LAHE_PANDOC;
  var now = Date.now();
  // LAHE_PANDOC=none behaves as a machine with no pandoc, notice and all. It
  // is how the tests reach the missing-pandoc path on a machine that has it.
  if (configured === "none") {
    located = { path: null, reason: "missing", at: now };
    return located;
  }
  var file = configured && path.isAbsolute(configured) && executable(configured) ? configured : onPath();
  if (!file) {
    located = { path: null, reason: "missing", at: now };
    return located;
  }
  if (!opts.background) {
    var answers = PROBES.map(function (args) {
      return childProcess.spawnSync(file, args, processOptions(opts.timeoutMs || COMMAND_TIMEOUT_MS));
    });
    if (answers.some(ranOut)) throw notYet(Promise.resolve(), true);
    located = judge(file, answers);
    return located;
  }
  if (!probing) {
    if (now < probeRestUntil && opts.restMs !== 0) throw notYet(Promise.resolve(), true);
    probing = Promise.all(PROBES.map(function (args) {
      return runLater(file, args, processOptions(opts.timeoutMs || TIMEOUT_MS));
    })).then(function (answers) {
      probing = null;
      if (answers.some(ranOut)) probeRestUntil = Date.now() + REST_MS;
      else located = judge(file, answers);
    });
  }
  throw notYet(probing);
}

/** What the answers to PROBES say about the pandoc at `file`. */
function judge(file, answers) {
  var version = answers[0].status === 0 ? parseVersion(answers[0].stdout) : null;
  var now = Date.now();
  if (!version) return { path: null, reason: "unreadable", detail: file, at: now };
  if (version.major < MIN_MAJOR || !knowsExtensions(answers[1])) {
    return { path: null, reason: "too-old", version: version.text, detail: file, at: now };
  }
  return { path: file, version: version.text, at: now };
}

/**
 * The helper-log sentence for a render pandoc did not do, or null when there
 * is nothing to say. The reader sees the rail's own fixed line instead
 * (src/layer/overlay.js), never this text.
 */
function noteFor(reason, detail) {
  if (reason === "forced" || !reason) return null;
  if (reason === "missing") return "pandoc is not installed, so Markdown fenced divs (::: blocks) render as plain text. Install pandoc 3 or newer (pandoc.org) to draw them.";
  if (reason === "too-old") return "pandoc " + (detail || "") + " is older than 3.0 or lacks a gfm extension Lahe names, so Markdown fenced divs render as plain text. Install pandoc 3 or newer.";
  if (reason === "unreadable") return "pandoc at " + (detail || "?") + " did not answer --version, so Markdown fenced divs render as plain text.";
  return "pandoc could not render a page (" + (detail || reason) + "), so it was drawn with marked and its ::: blocks show as plain text.";
}

var filterHash = null;
function hashOf(markdown, version) {
  if (filterHash === null) {
    try { filterHash = crypto.createHash("sha256").update(fs.readFileSync(FILTER)).digest("hex"); }
    catch (err) { filterHash = "unreadable"; }
  }
  return crypto.createHash("sha256").update(String(version)).update("\u0000").update(filterHash)
    .update("\u0000").update(markdown).digest("hex");
}

// Only pandoc's raw output is kept, or its failure. Link classification and
// URL rewriting depend on the render's folder and registry, so markdown.js
// runs them on every render, cached or not.
function remember(key, outcome) {
  cache.set(key, outcome);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return outcome;
}

// pandoc gets only what it needs. LUA_PATH, LUA_CPATH and XDG_DATA_HOME would
// change what the filter's require and the data directory load.
function childEnv() {
  var env = { HOME: os.homedir(), LANG: "C.UTF-8" };
  ["SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "TMPDIR"].forEach(function (name) {
    if (process.env[name]) env[name] = process.env[name];
  });
  return env;
}

/**
 * Markdown to HTML through pandoc and LAHE's filter.
 *
 * @param {string} markdown the body, frontmatter already removed. Text only:
 *   pandoc is never handed a path, so a notes review's no-follow read is the
 *   only read.
 * @param {{ignoreEnv?: boolean, background?: string|null, timeoutMs?: number, restMs?: number}} [options]
 *   background is the helper's way to ask: the page the render is for, so one
 *   page has one render waiting. timeoutMs and restMs are for tests.
 * @returns {{html: string|null, reason: string|null, note: string|null}}
 *   html null means render with marked; note is the sentence to say once.
 * @throws an error with `pending: true` when there is no answer yet
 */
function render(markdown, options) {
  var opts = options || {};
  // ignoreEnv: a caller that asked for pandoc by name (renderPage's engine
  // option) gets it even when the environment forces marked.
  if (forcedMarked() && !opts.ignoreEnv) return { html: null, reason: "forced", note: null };
  var where = locate(opts);
  if (!where.path) return { html: null, reason: where.reason, note: noteFor(where.reason, where.version || where.detail) };
  var text = String(markdown);
  var key = hashOf(text, where.version);
  var hit = cache.get(key);
  if (hit && hit.restUntil) {
    if (Date.now() < hit.restUntil && opts.restMs !== 0) throw notYet(Promise.resolve(), true);
    cache.delete(key);
  } else if (hit) {
    cache.delete(key);
    if (!hit.retryAt || Date.now() < hit.retryAt) {
      cache.set(key, hit);
      return hit;
    }
  }
  if (Buffer.byteLength(text, "utf8") > MAX_INPUT) return remember(key, failed("larger than " + (MAX_INPUT / 1024 / 1024) + " MB"));
  if (opts.background) throw notYet(renderLater(key, where.path, text, opts));
  var result = childProcess.spawnSync(where.path, RENDER_ARGS, processOptions(opts.timeoutMs || COMMAND_TIMEOUT_MS, text));
  if (ranOut(result)) throw notYet(Promise.resolve(), true);
  return keep(key, outcomeOf(result));
}

/** The promise of the page's render: the one it already waits for, else this text's. */
function renderLater(key, file, text, opts) {
  var page = opts.background;
  if (jobOf.has(page)) return jobOf.get(page);
  if (!jobs.has(key)) {
    jobs.set(key, runLater(file, RENDER_ARGS, processOptions(opts.timeoutMs || TIMEOUT_MS, text)).then(function (result) {
      jobs.delete(key);
      if (ranOut(result)) remember(key, notFinished(key));
      else keep(key, outcomeOf(result));
    }));
  }
  var job = jobs.get(key);
  jobOf.set(page, job);
  job.then(function () { jobOf.delete(page); });
  return job;
}

/** What to remember about a text pandoc ran out of time on: a rest, then a plain page. */
function notFinished(key) {
  var count = (tries.get(key) || 0) + 1;
  tries.set(key, count);
  if (count < MAX_TRIES) return { restUntil: Date.now() + REST_MS };
  return Object.assign(failed("it did not finish in time, " + count + " times"), { retryAt: Date.now() + RETRY_MS });
}

/** Keep an outcome and return it, or forget a pandoc that is no longer there. */
function keep(key, outcome) {
  tries.delete(key);
  if (outcome.reason !== "gone") return remember(key, outcome);
  // pandoc was found once and has been uninstalled since. Forget it, so the
  // next render looks again and the notice says "not installed", not
  // "could not render".
  located = { path: null, reason: "missing", at: Date.now() };
  cache.clear();
  return { html: null, reason: "missing", note: noteFor("missing") };
}

function failed(detail) {
  return { html: null, reason: "failed", note: noteFor("failed", detail) };
}

var RENDER_ARGS = [
  "--from", FROM,
  "--to", "html5",
  "--wrap=preserve",
  "--sandbox",
  "--data-dir", NO_DATA_DIR,
  "--metadata", "lahe-nonce=" + NONCE,
  "--lua-filter", FILTER
];

/** What one finished pandoc said. Never asked about one that ran out of time. */
function outcomeOf(result) {
  // EPIPE only says pandoc stopped reading. When it also exited with a failure,
  // its status and stderr are the reason, and they are below. A clean exit that
  // left input unread rendered part of the page, so it stays a failure.
  var stoppedReading = result.error && result.error.code === "EPIPE" && typeof result.status === "number" && result.status !== 0;
  if (result.error && !stoppedReading) {
    if (result.error.code === "ENOENT") return { html: null, reason: "gone", note: null };
    return failed(String(result.error.code || result.error.message));
  }
  if (result.status !== 0) {
    var first = String(result.stderr || "").split(/\r?\n/).filter(Boolean)[0] || "exit " + (result.status === null ? result.signal : result.status);
    return failed(first.slice(0, 200));
  }
  return { html: result.stdout, reason: null, note: null };
}

/**
 * What a cached page depends on: which pandoc renders, or none. The page
 * server's render cache keys on it, so a page cached while pandoc was missing
 * renders again once pandoc is found. Takes locate's options, and throws as it does.
 */
function engineKey(options) {
  if (forcedMarked()) return "marked:forced";
  var where = locate(options);
  return where.path ? "pandoc:" + where.path + ":" + where.version : "marked:" + where.reason;
}

/** For tests: forget the located binary, the cache and the filter hash. Not for use while a render runs. */
function reset() {
  located = null;
  filterHash = null;
  probeRestUntil = 0;
  cache.clear();
  tries.clear();
}

module.exports = {
  NONCE: NONCE,
  NO_DATA_DIR: NO_DATA_DIR,
  FILTER: FILTER,
  FROM: FROM,
  EXTRA_DIRS: EXTRA_DIRS,
  MIN_MAJOR: MIN_MAJOR,
  TIMEOUT_MS: TIMEOUT_MS,
  COMMAND_TIMEOUT_MS: COMMAND_TIMEOUT_MS,
  REST_MS: REST_MS,
  RETRY_MS: RETRY_MS,
  parseVersion: parseVersion,
  locate: locate,
  engineKey: engineKey,
  noteFor: noteFor,
  render: render,
  within: within,
  busy: busy,
  settled: settled,
  reset: reset
};
