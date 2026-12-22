/*
 * read-when: Comparing many recorded paths with one real path, where a realpath call for each is too slow.
 */

// Which real path a recorded path leads to, remembered. A page load compares
// the page's file with every path every review recorded, and most reviews on a
// machine can record a file of the same name (report.md, index.html), so asking
// the disk about each cost thousands of realpath calls a load.
//
// WHAT IT MAY BE USED FOR. `likely()` narrows a list; the caller asks the disk
// about the few paths that are left before it acts on one. So a wrong yes costs
// one realpath and nothing else. A wrong no would hide a review, so:
//
//   - a path through symlinks remembers each link and what it said, and every
//     link is read again once per turn of the event loop. A folder link that is
//     pointed at the newest run is followed at once;
//   - a missing file gets the real path it would have if it were made, so one
//     that comes back is found at once;
//   - what is left is a real folder, or a missing file, replaced by a symlink.
//     refresh() sees that when review_files.js has the review's turn.
//
// Node-only.

"use strict";

var fs = require("node:fs");
var path = require("node:path");

// Past this many links a path is a loop, and is left as it is spelled.
var LINKS_MAX = 40;
var held = new Map();
var linksNow = null;

function realOrNull(file) {
  try { return fs.realpathSync.native(file); } catch (err) { return null; }
}

function targetOf(link) {
  if (!linksNow) {
    linksNow = new Map();
    var clear = setImmediate(function () { linksNow = null; });
    if (clear && typeof clear.unref === "function") clear.unref();
  }
  if (!linksNow.has(link)) {
    var to = null;
    try { to = fs.readlinkSync(link); } catch (err) { to = null; }
    linksNow.set(link, to);
  }
  return linksNow.get(link);
}

function current(node) {
  return node.links.every(function (link) { return targetOf(link.at) === link.to; });
}

function nodeOf(file, depth) {
  var node = held.get(file);
  if (node && current(node)) return node;
  node = resolve(file, depth);
  held.set(file, node);
  return node;
}

function resolve(file, depth) {
  var above = path.dirname(file);
  if (above === file || depth > LINKS_MAX) return { real: file, links: [] };
  var parent = nodeOf(above, depth);
  var here = path.join(parent.real, path.basename(file));
  var stat = null;
  try { stat = fs.lstatSync(here); } catch (err) { stat = null; }
  if (!stat) return { real: here, links: parent.links };
  if (!stat.isSymbolicLink()) return { real: realOrNull(here) || here, links: parent.links };
  var to = targetOf(here);
  if (to === null) return { real: here, links: parent.links };
  var through = nodeOf(path.resolve(parent.real, to), depth + 1);
  return { real: through.real, links: parent.links.concat([{ at: here, to: to }], through.links) };
}

/** The real path `file` leads to, or would if it were there. `file` is absolute and normalized. */
function likely(file) {
  return nodeOf(file, 0).real;
}

/** Forget a remembered path the disk now disagrees with. */
function refresh(file) {
  if (!held.has(file)) return;
  var real = realOrNull(file);
  if (real !== null && real === held.get(file).real) return;
  if (real === null) {
    var above = path.dirname(file);
    var parent = realOrNull(above);
    if (parent === null || path.join(parent, path.basename(file)) === held.get(file).real) return;
  }
  for (var one = file; !!one; one = path.dirname(one)) {
    held.delete(one);
    if (path.dirname(one) === one) return;
  }
}

module.exports = { likely: likely, refresh: refresh };
