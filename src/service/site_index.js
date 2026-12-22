/*
 * read-when: Looking up which site holds a file, or adding a question that would loop over every site.
 */

// The registry's sites, found by path instead of by looking at each one. A
// machine holds thousands of sites, and the questions below run many times per
// request, so none of them may walk the list (docs/ongoing/PERFORMANCE.md).
//
// Every answer comes back in the registry's own list order. The callers' rules
// (deepest root, page-only first, mounts last, first of a tie) stay with the
// callers, which apply them to the few sites named here.
//
// Node-only.

"use strict";

var path = require("node:path");

function add(map, key, item) {
  var held = map.get(key);
  if (held) held.push(item);
  else map.set(key, [item]);
}

/**
 * Every string that `file` equals or starts with followed by a separator: the
 * only roots for which `file === root || file.indexOf(root + sep) === 0`. Cut
 * from the text as given, never through path.dirname, so a path that is not
 * normalized gets the answer that comparison gives.
 */
function eachHolder(file, visit) {
  visit(file);
  for (var at = file.lastIndexOf(path.sep); at !== -1; at = at > 0 ? file.lastIndexOf(path.sep, at - 1) : -1) {
    visit(file.slice(0, at));
  }
}

function inListOrder(items) {
  return items.sort(function (a, b) { return a.at - b.at; });
}

/** @param {{name: string, site: object}[]} list the registry's list */
function createSiteIndex(list) {
  var roots = new Map();
  var mounted = new Map();
  var prefixes = new Map();
  var linked = new Map();
  var checkouts = new Map();
  list.forEach(function (entry, at) {
    var site = entry.site;
    var item = { at: at, name: entry.name, site: site };
    add(roots, site.root, item);
    Object.keys(site.mounts || {}).forEach(function (prefix) {
      add(prefixes, prefix, item);
      if (site.mode !== "page-only" && typeof site.mounts[prefix] === "string") add(mounted, site.mounts[prefix], item);
    });
    Object.keys(site.linked_files || {}).forEach(function (file) { add(linked, file, item); });
    if (site.worktree_root && typeof site.main_checkout === "string" && site.main_checkout) add(checkouts, site.main_checkout, item);
  });

  function gather(map, file) {
    var out = [];
    eachHolder(file, function (one) {
      var held = map.get(one);
      if (held) out.push.apply(out, held);
    });
    return inListOrder(out);
  }

  return {
    size: list.length,
    /** The sites of either mode whose root is exactly this path. */
    withRoot: function (root) { return (roots.get(root) || []).slice(); },
    /** The sites of either mode whose root is this path or a folder above it. */
    containing: function (file) { return gather(roots, file); },
    /** The first folder site with a mount that holds this path, or null. */
    mounting: function (file) { return gather(mounted, file)[0] || null; },
    /** The sites that have this mount prefix. */
    withPrefix: function (prefix) { return (prefixes.get(prefix) || []).slice(); },
    /** The sites whose link table names this file. */
    linking: function (file) { return (linked.get(file) || []).slice(); },
    /** The sites served from a worktree of a checkout that holds this path. */
    worktreesOver: function (file) { return gather(checkouts, file); },
    /** The sites served from a worktree of a checkout above or below this path. */
    worktreesNear: function (root) {
      var out = gather(checkouts, root);
      // One step per checkout, not per site: a machine holds few of them.
      checkouts.forEach(function (held, main) {
        if (main.indexOf(root + path.sep) === 0) out.push.apply(out, held);
      });
      return inListOrder(out);
    }
  };
}

/** The index a registry keeps, or one made from the list of a stand-in that keeps none. */
function indexOf(sites) {
  return typeof sites.index === "function" ? sites.index() : createSiteIndex(sites.list());
}

module.exports = { createSiteIndex: createSiteIndex, indexOf: indexOf };
