/*
 * read-when: Reading every review's meta.json to answer one question, or changing who may write a meta.json.
 */

// Every review's meta.json, read once and kept, so a page load does not look at
// thousands of files to find the one review that answers on it.
//
// HOW A CHANGE IS SEEN. Every meta.json is written by one function
// (reviews.js, persist), and it says so here with wrote():
//
//   in this process        the review is marked, and read again on the next ask
//   in another process     `lahe add` writes a review no helper holds. It
//                          appends the id to meta-writes.log after the file is
//                          in place, and the next ask reads the lines it has
//                          not seen: one stat when there are none
//
// A new or removed review folder moves the reviews folder's own time. What is
// left is a file changed by hand, or a recorded folder that became a symlink
// (real_paths.js). For those, each ask looks at RECHECK reviews in turn, and the
// helper's 15-second timer at TICK_REVIEWS more: 7,300 reviews in ten minutes.
//
// Node-only.

"use strict";

var fs = require("node:fs");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var realPaths = require("./real_paths.js");
var stateDir = require("./state_dir.js");

var WRITES_FILE = "meta-writes.log";
var RECHECK = 32;
var TICK_REVIEWS = 200;
// A coarse folder clock can stamp a second new entry with the time of the look
// before it, so a folder that moved this recently is listed again.
var SETTLE_MS = 2000;

// state folder -> what is kept for it.
var worlds = new Map();

function statOrNull(file) {
  try { return fs.statSync(file); } catch (err) { return null; }
}

function rootKeyOf(root) {
  var stat = statOrNull(root);
  return stat && Date.now() - stat.mtimeMs > SETTLE_MS ? stat.mtimeMs + ":" + stat.ino : null;
}

/** The absolute paths a review recorded, once each. */
function pathsIn(meta) {
  if (!meta) return [];
  var out = [];
  [meta.target_path, meta.source_path].concat(meta.target_paths, meta.source_paths).forEach(function (one) {
    if (typeof one !== "string" || !path.isAbsolute(one)) return;
    var file = path.resolve(one);
    if (out.indexOf(file) === -1) out.push(file);
  });
  return out;
}

/** `serving`: page loads will be answered from this, so its paths are resolved as it is filled. */
function createWorld(dir, serving) {
  // id -> {key, meta}, in the folder listing's order. A review with no readable
  // meta.json is held with meta null, so it is looked at in turn like any other.
  var held = new Map();
  var marked = new Set();
  var rootKey = null;
  var listed = false;
  var logSize = 0;
  var at = 0;
  var out = null;
  var rechecked = false;
  var filled = false;

  function writesPath() {
    return path.join(dir, WRITES_FILE);
  }

  /** Read one review again when its file moved. */
  function look(id) {
    var before = held.get(id);
    var file;
    try { file = stateDir.metaPath(dir, id); } catch (err) { file = null; }
    var stat = file ? statOrNull(file) : null;
    var key = stat ? stat.mtimeMs + ":" + stat.size + ":" + stat.ino : null;
    if (before && before.key === key && key !== null) return;
    var meta = null;
    if (stat) {
      try { meta = JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { meta = null; }
    }
    if (!meta || typeof meta.token !== "string") meta = null;
    // Handed to every caller, so nobody may change it. Frozen also says that
    // what is worked out from it can be kept (page_routes.js, placesOf).
    if (meta) meta = Object.freeze(Object.assign({ id: id }, meta));
    if (meta || (before && before.meta)) out = null;
    held.set(id, { key: key, meta: meta });
  }

  function list() {
    var key = rootKeyOf(stateDir.reviewsRoot(dir));
    if (listed && key !== null && key === rootKey) return [];
    rootKey = key;
    listed = true;
    var entries;
    try { entries = fs.readdirSync(stateDir.reviewsRoot(dir), { withFileTypes: true }); } catch (err) { entries = []; }
    var before = held;
    var fresh = [];
    held = new Map();
    entries.forEach(function (entry) {
      if (!entry.isDirectory() || !protocol.isSafeId(entry.name)) return;
      var kept = before.get(entry.name);
      if (!kept) fresh.push(entry.name);
      held.set(entry.name, kept || { key: null, meta: null });
    });
    if (fresh.length || held.size !== before.size) out = null;
    return fresh;
  }

  function writtenElsewhere() {
    var stat = statOrNull(writesPath());
    if (!stat || stat.size === logSize) return [];
    if (stat.size < logSize) logSize = 0;
    var bytes = Buffer.alloc(stat.size - logSize);
    var fd = null;
    try {
      fd = fs.openSync(writesPath(), "r");
      fs.readSync(fd, bytes, 0, bytes.length, logSize);
    } catch (err) {
      return [];
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
    // A line still being written is left for the next ask.
    var text = bytes.toString("utf8");
    var end = text.lastIndexOf("\n") + 1;
    logSize += Buffer.byteLength(text.slice(0, end));
    return text.slice(0, end).split("\n").filter(function (id) { return held.has(id); });
  }

  /** Look again at the next reviews in turn, whatever was said about them. */
  function recheck() {
    var ids = Array.from(held.keys());
    for (var i = 0; i < Math.min(RECHECK, ids.length); i += 1) {
      var id = ids[at % ids.length];
      at = (at + 1) % ids.length;
      look(id);
      pathsIn(held.get(id).meta).forEach(realPaths.refresh);
    }
  }

  function recheckOnceATurn() {
    if (rechecked) return;
    rechecked = true;
    var clear = setImmediate(function () { rechecked = false; });
    if (clear && typeof clear.unref === "function") clear.unref();
    recheck();
  }

  /** The first look at every review, stopping after each `count` of them. */
  function* filling(count) {
    var size = statOrNull(writesPath());
    logSize = size ? size.size : 0;
    var ids = list();
    for (var i = 0; i < ids.length; i += 1) {
      look(ids[i]);
      if (serving) pathsIn(held.get(ids[i]).meta).forEach(realPaths.likely);
      if ((i + 1) % count === 0) yield;
    }
    filled = true;
  }

  function read() {
    if (!filled) {
      var step = filling(Infinity);
      while (!step.next().done) { /* all of it, now */ }
    } else {
      list().forEach(look);
      Array.from(marked).forEach(look);
      writtenElsewhere().forEach(look);
      recheckOnceATurn();
    }
    marked.clear();
    if (!out) {
      out = [];
      held.forEach(function (one, id) {
        if (one.meta) out.push({ id: id, meta: one.meta });
      });
    }
    return out;
  }

  return {
    read: read,
    filling: filling,
    /** What the last look found, with no look now. */
    held: function (id) {
      var one = held.get(id);
      return one ? one.meta : null;
    },
    recheck: recheck,
    mark: function (id) { marked.add(id); },
    of: function (id) {
      read();
      var one = held.get(id);
      return one ? one.meta : null;
    }
  };
}

/**
 * Keep the reviews of a state folder for as long as this process serves it: the
 * helper, from its start to its close. Nothing is kept for a folder no helper
 * in this process holds, so a command reads the disk as it always has.
 */
function hold(dir) {
  var key = path.resolve(dir);
  if (!worlds.has(key)) worlds.set(key, createWorld(dir, true));
}

function isHeld(dir) {
  return worlds.has(path.resolve(dir));
}

function release(dir) {
  worlds.delete(path.resolve(dir));
}

function worldOf(dir) {
  return worlds.get(path.resolve(dir)) || createWorld(dir, false);
}

/** The timer's share of the look in turn, letting requests in between. */
async function tick(dir) {
  for (var done = 0; done < TICK_REVIEWS && isHeld(dir); done += RECHECK) {
    worldOf(dir).recheck();
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
}

/** Every review with a readable meta.json, {id, meta}, in the folder listing's order. */
function read(dir) {
  return worldOf(dir).read();
}

/** One review's meta.json, or null. */
function metaOf(dir, id) {
  return worldOf(dir).of(id);
}

/** meta.json of `id` was just written by this process. Called after the write. */
function wrote(dir, id) {
  var world = worlds.get(path.resolve(dir));
  if (world) return world.mark(id);
  stateDir.appendLine(path.join(dir, WRITES_FILE), id + "\n");
}

module.exports = { WRITES_FILE: WRITES_FILE, RECHECK: RECHECK, TICK_REVIEWS: TICK_REVIEWS, tick: tick, hold: hold, isHeld: isHeld, release: release, worldOf: worldOf, read: read, metaOf: metaOf, wrote: wrote };
