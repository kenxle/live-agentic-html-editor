/*
 * read-when: Changing how the helper re-renders a Markdown review after its source changes, or when the page does not reload.
 */

// LAHE re-renders a Markdown review's page itself.
//
// Owner: 3A. Read with src/service/reviews.js (the mtime stat this hangs off)
// and src/server/rendering/artifact.ts (the render it calls).
//
// THE FAILURE THIS REMOVES. `lahe review notes.md` renders the Markdown into an
// artifact HTML file and puts the review on THAT file. The reload trigger stats
// the artifact, because the artifact is what the browser is showing. An agent
// that edits notes.md and does not rerun the review command leaves the artifact
// exactly as it was: nothing the helper watches has moved, so the page never
// reloads. The agent then replies handled, the item retires, replay stops
// re-applying it, and the reviewer's own edit disappears the next time they
// refresh. They make it again. It disappears again. Reported by the owner after
// making one edit three times.
//
// So the rebuild is not the agent's job any more. When the poll asks for the
// artifact's modification time, this module asks first whether the Markdown
// behind it is newer, and if it is, renders the artifact again. The number the
// poll then reports is the new render's, the page reloads onto it, and no agent
// had to remember anything.
//
// FIVE RULES, and each one is a thing that must not happen.
//
//  1. A STAT WHEN ASKED, NOT A WATCHER. Same shape as the mtime stat it runs
//     in front of, and for the same reason: two stats a second per review is
//     nothing, and a watcher would mean fd lifetimes, rename handling and a
//     restart story for a fact that is one syscall.
//
//  2. FAIL SOFT, ALWAYS. The poll route is what the reviewer's page depends on.
//     A source that was deleted, a source that cannot be read, a render that
//     throws on malformed input: all of them log and answer exactly as before.
//     Nothing in here may cost the reviewer their poll.
//
//  3. ONLY MARKDOWN, AND ONLY OUR OWN ARTIFACT. A review whose target is the
//     reviewer's own build output is never rewritten: that file belongs to
//     their build, and writing it would be this tool editing a working tree
//     nobody enrolled. The test is exact rather than approximate: the target
//     must be the very path markdown.artifactPath mints for that source in that
//     session.
//
//  4. THE SAME RENDER `lahe review` PRODUCES. It calls markdown.writeArtifact,
//     the same function src/cli/commands/review.js calls, so the Mermaid script,
//     the fonts, the asset prefix and the translated local links are whatever
//     that function does today. Nothing here reimplements any of it.
//
//  5. NEVER WAIT FOR PANDOC. The helper is shared by every page and agent, so
//     the render runs beside it. While it is not ready the page keeps the
//     render it has, the answer carries the pending error, and every later ask
//     asks again.
//
// Node-only. Not in the layer bundle.

"use strict";

var fs = require("node:fs");
var path = require("node:path");

var markdown = require("./markdown.js");
var stateDir = require("./state_dir.js");
var pageRoutes = require("./page_routes.js");

// Several callers can ask inside one tick (the poll's mtime stat, and a reply
// fold judging a handled claim against the page). They share one answer for
// this long, so the cheap case is two stats rather than two renders.
var REBUILD_TTL_MS = 500;

/** One review's meta.json, or null. Never throws. */
function readMeta(dir, reviewId) {
  var file;
  try {
    file = stateDir.metaPath(dir, reviewId);
  } catch (error) {
    return null;
  }
  try {
    var parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function mtimeMs(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch (error) {
    return null;
  }
}

function realOr(file) {
  try {
    return fs.realpathSync.native(file);
  } catch (error) {
    return path.resolve(file);
  }
}

/** Is `file` one a refresh() answer says is not drawn yet? */
function waitsFor(refreshed, file) {
  return !!refreshed && !!refreshed.pending && refreshed.waitingFor.indexOf(realOr(file)) !== -1;
}

/**
 * Is this review one whose page LAHE renders, and which file pair is it?
 *
 * @param {string} dir the state directory
 * @param {object} review a review record or meta.json object
 * @returns {{source: string, target: string, session: string}|null}
 */
function renderableOf(dir, review) {
  if (!review || typeof review !== "object") return null;
  var source = typeof review.source_path === "string" ? review.source_path : "";
  var target = typeof review.target_path === "string" ? review.target_path : "";
  return pairFor(dir, review, source, [target]);
}

/**
 * Every Markdown page this review renders: each of its sources (source_path
 * and source_paths) whose artifact, minted in this review's session, is one of
 * its recorded targets. A review can hold more than one (reviews.recordPaths).
 *
 * @returns {{source: string, target: string, session: string}[]}
 */
function renderablesOf(dir, review) {
  if (!review || typeof review !== "object") return [];
  var targets = (Array.isArray(review.target_paths) ? review.target_paths : []).concat(
    typeof review.target_path === "string" && review.target_path ? [review.target_path] : []
  );
  var sources = [review.source_path].concat(Array.isArray(review.source_paths) ? review.source_paths : []);
  var out = [];
  sources.forEach(function (source) {
    if (typeof source !== "string" || !source) return;
    var pair = pairFor(dir, review, source, targets);
    if (pair && !out.some(function (one) { return one.source === pair.source; })) out.push(pair);
  });
  return out;
}

function pairFor(dir, review, source, targets) {
  if (!source || !targets.some(Boolean)) return null;
  if (!markdown.isMarkdown(source)) return null;
  var session = typeof review.agent_session_id === "string" ? review.agent_session_id : "";
  if (!session) return null;
  var ours;
  try {
    ours = markdown.artifactPath(dir, session, source);
  } catch (error) {
    return null;
  }
  // Rule 3. Anything that is not the exact artifact this tool minted for this
  // source in this session belongs to somebody else's build.
  var mine = targets.some(function (target) {
    return typeof target === "string" && target && path.resolve(target) === path.resolve(ours);
  });
  if (!mine) return null;
  return { source: path.resolve(source), target: path.resolve(ours), session: session };
}

/**
 * The re-render trigger for one state directory.
 *
 * @param {{dir: string, log?: object, clock?: function, ttlMs?: number}} options
 */
function createRebuilder(options) {
  var opts = options || {};
  if (!opts.dir) throw new Error("createRebuilder: dir is required");
  var dir = opts.dir;
  var log = opts.log || null;
  var clock = typeof opts.clock === "function" ? opts.clock : Date.now;
  var ttl = typeof opts.ttlMs === "number" ? opts.ttlMs : REBUILD_TTL_MS;
  var askedAt = Object.create(null);
  var lastRenderAt = Object.create(null);
  // A failure that lasts says itself once. A source an agent deleted, or a
  // document the renderer cannot take, is asked about twice a second for as
  // long as the reviewer's page is open, and a line per ask buries every other
  // thing in helper.log under one unchanging sentence. The reason is part of
  // the key, so a source that goes missing and then fails to render says both.
  // A successful render clears it, so the same failure later is news again.
  var toldAbout = Object.create(null);

  function note(message) {
    if (log && typeof log.helperLog === "function") log.helperLog(message);
  }

  /** Say this once per review per reason, until the next good render. */
  function noteOnce(id, reason, message) {
    var key = String(id) + "" + reason;
    if (toldAbout[key]) return;
    toldAbout[key] = true;
    note(message);
  }

  /**
   * Re-render this review's page if the Markdown behind it has moved.
   *
   * @param {object} review a review record, or a meta.json object
   * @returns {{rendered: boolean, reason: string, pending?: Error, waitingFor?: string[]}}
   *   `reason` is for tests and the helper log; no caller is expected to branch
   *   on it. `pending` when a source is newer than its render and pandoc is
   *   still on it, with the real paths of every such source and render in
   *   `waitingFor`: a review can hold several pages, and the others are current.
   */
  function refresh(review) {
    var id = review && typeof review.id === "string" ? review.id : null;
    var pairs = renderablesOf(dir, review);
    if (!pairs.length) return { rendered: false, reason: "not-a-rendered-markdown-review" };

    var now = clock();
    if (id && askedAt[id] !== undefined && now - askedAt[id] < ttl) {
      return { rendered: false, reason: "asked-within-the-window" };
    }
    if (id) askedAt[id] = now;
    // Every page of the review, each on its own; the first one that rendered
    // or said why it did not is the answer.
    var answers = pairs.map(function (pair) { return refreshPair(review, id, pair); });
    var notReady = answers.filter(function (one) { return one.pending; });
    if (notReady.length) {
      // Not an answer to share: the next caller asks again.
      if (id) delete askedAt[id];
      return Object.assign({}, notReady[0], {
        waitingFor: notReady.reduce(function (files, one) { return files.concat(one.waitingFor); }, [])
      });
    }
    var rendered = answers.filter(function (one) { return one.rendered; });
    return rendered.length ? rendered[0] : answers[0];
  }

  function refreshPair(review, id, pair) {
    var sourceAt = mtimeMs(pair.source);
    if (sourceAt === null) {
      // The source moved or was deleted. The artifact on disk is still a real
      // page with the reviewer's review on it, so it is left alone.
      noteOnce(
        id,
        "source-missing",
        "review " + String(id) + ": the Markdown behind this page is gone, so it was not re-rendered"
      );
      return { rendered: false, reason: "source-missing" };
    }
    var targetAt = mtimeMs(pair.target);
    if (targetAt !== null && sourceAt <= targetAt) {
      return { rendered: false, reason: "artifact-is-current" };
    }

    var result;
    try {
      // A notes review's source is read without following a symlink, on every
      // render and not only the first (security review 5).
      result = markdown.writeArtifact(dir, pair.session, pair.source, {
        noFollow: !!review && review.notes === true,
        background: true
      });
    } catch (error) {
      if (error.pending) {
        if (error.stalled) {
          noteOnce(id, "render-slow", "review " + String(id) + ": " + error.message + ", so the page keeps the render it has: " + pair.source);
        }
        return {
          rendered: false,
          reason: "render-pending",
          pending: error,
          waitingFor: [realOr(pair.source), realOr(pair.target)]
        };
      }
      // Rule 2. A Markdown file mid-save, or one the renderer cannot take, is
      // not a reason for the poll to fail. The page keeps the render it has.
      noteOnce(
        id,
        "render-failed",
        "review " + String(id) + ": could not re-render " + pair.source + ", so the page keeps the render it has: " +
          error.message
      );
      return { rendered: false, reason: "render-failed" };
    }
    // The page is the site's render of the source, from the shared cache.
    // Rendering it here warms that cache and puts any new link mounts on the
    // site; the links it records give a linked document this review's rail.
    // The state-folder copy above is what an older address and the handled
    // check's fallback read.
    try {
      pageRoutes.renderForFile(dir, pair.source);
    } catch (error) {
      // Saved again since the line above. The next ask renders that version.
      if (!error.pending) throw error;
    }
    if (id) pageRoutes.recordLinkedFor(dir, pair.source, id, result.linked);
    if (id) {
      lastRenderAt[id] = new Date(clock()).toISOString();
      delete toldAbout[String(id) + "\u001fsource-missing"];
      delete toldAbout[String(id) + "\u001frender-failed"];
      delete toldAbout[String(id) + "\u001frender-slow"];
    }
    note("review " + String(id) + ": re-rendered " + pair.source + " because it is newer than the page");
    return { rendered: true, reason: "source-is-newer" };
  }

  /** The same, for a caller that holds only the review id. */
  function refreshById(reviewId) {
    var meta = readMeta(dir, reviewId);
    if (!meta) return { rendered: false, reason: "no-meta" };
    if (typeof meta.id !== "string") meta = Object.assign({}, meta, { id: reviewId });
    return refresh(meta);
  }

  /** When this helper last re-rendered a review's page, as an ISO string, or null. */
  function lastRebuildAt(reviewId) {
    return lastRenderAt[reviewId] || null;
  }

  return {
    refresh: refresh,
    refreshById: refreshById,
    lastRebuildAt: lastRebuildAt
  };
}

module.exports = {
  REBUILD_TTL_MS: REBUILD_TTL_MS,
  readMeta: readMeta,
  renderableOf: renderableOf,
  renderablesOf: renderablesOf,
  waitsFor: waitsFor,
  createRebuilder: createRebuilder
};
