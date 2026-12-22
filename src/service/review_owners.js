/*
 * read-when: Changing how a long-running process remembers who owns each review, or when a moved review is missed.
 */

// Which agent session owns each review, remembered between looks.
//
// The answer is always meta.json's. This keeps what it read and reads a file
// again only when the file's stat moved. It lives in one process's memory and
// writes nothing.
//
// TWO READERS. The helper's Library sweep asks about every review at once
// (owners). A monitor asks which reviews one session owns, every few seconds
// (ownedBy), and must not stat every review on the machine each time. It stats:
//
//   - the reviews the session owned last time, which covers a review moved away
//   - reviews with no real owner: legacy, unreadable or without meta.json.
//     Taking one of these is how the tool moves a review to a session
//     (reviews.adopt)
//   - reviews new to the listing
//   - reviews service.json says the session owns, when this remembers otherwise
//   - SLICE others, taking turns. No command moves a review from one real
//     session to another, so this is for a meta.json changed by hand or a
//     folder removed and made again: seen within a few minutes
//
// Node-only.

"use strict";

var fs = require("node:fs");
var path = require("node:path");

var stateDir = require("./state_dir.js");
var agentSessions = require("./agent_sessions.js");

// Other sessions' reviews stat'ed again on each ownedBy call.
var SLICE = 256;

/**
 * What says a file changed. Null for anything that is not a plain file, so the
 * caller reads it through its checked path every time, which refuses it. The
 * change time catches a permission change, which moves nothing else.
 */
function fileKey(file) {
  var stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return null;
  return stat.size + ":" + stat.mtimeMs + ":" + stat.ctimeMs + ":" + stat.ino;
}

function createReviewOwners() {
  var seen = new Map();
  var turn = 0;

  /** One review's owner, or null when meta.json names none or cannot be read. */
  function look(dir, root, reviewId) {
    var key = fileKey(path.join(root, reviewId, "meta.json"));
    var held = seen.get(reviewId);
    if (key && held && held.key === key) return held.owner;
    var owner = null;
    try {
      var meta = JSON.parse(fs.readFileSync(stateDir.metaPath(dir, reviewId), "utf8"));
      owner = meta && typeof meta.agent_session_id === "string" ? meta.agent_session_id : null;
    } catch (err) {
      // A read that failed is tried again next time, whatever the stat says.
      key = null;
    }
    seen.set(reviewId, { key: key, owner: owner });
    return owner;
  }

  function forgetUnlisted(ids) {
    var listed = new Set(ids);
    seen.forEach(function (held, id) {
      if (!listed.has(id)) seen.delete(id);
    });
  }

  /**
   * The sessions that own at least one of these reviews, every one looked at.
   *
   * @returns {Object<string, true>}
   */
  function owners(dir, ids) {
    var root = stateDir.reviewsRoot(dir);
    var out = Object.create(null);
    ids.forEach(function (id) {
      var owner = look(dir, root, id);
      if (owner) out[owner] = true;
    });
    forgetUnlisted(ids);
    return out;
  }

  /**
   * The reviews of `ids` that the session owns, in the order given.
   *
   * @param {string} dir the state folder
   * @param {string} sessionId
   * @param {string[]} ids every review on disk now
   * @param {object} [claims] service.json's reviews map
   */
  function ownedBy(dir, sessionId, ids, claims) {
    if (!ids.length) return [];
    var root = stateDir.reviewsRoot(dir);
    var from = turn % ids.length;
    turn = from + SLICE;
    var mine = ids.filter(function (id, index) {
      var held = seen.get(id);
      var again = !held ||
        held.owner === sessionId ||
        held.owner === null ||
        held.owner === agentSessions.LEGACY_ID ||
        !!(claims && claims[id] && claims[id].agent_session_id === sessionId) ||
        (index - from + ids.length) % ids.length < SLICE;
      var owner = again ? look(dir, root, id) : held.owner;
      return (owner === null ? agentSessions.LEGACY_ID : owner) === sessionId;
    });
    forgetUnlisted(ids);
    return mine;
  }

  return { owners: owners, ownedBy: ownedBy };
}

module.exports = {
  SLICE: SLICE,
  createReviewOwners: createReviewOwners,
  fileKey: fileKey
};
