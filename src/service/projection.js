/*
 * read-when: Changing how the event log folds into review state and review.json, or when review state looks wrong.
 * not-for: The exact bytes of review.json; see src/shared/review_format.js.
 */

// The projection: the append-only log read back into the current state of a
// review, and from there into `review.json` and into the reply state the
// library polls.
//
// Owner: 3A. Imported by: the helper (src/service/index.js hands it to the
// router as deps.projection), the `review.read` route, status, and the reply
// folder.
//
// Architecture D5 (the log is the source of truth and everything else is a
// projection of it), D6 (the agent contract is one JSON file), and D12 (page
// text is data, reviewer text is intent). The BYTES of review.json are
// src/shared/review_format.js's, frozen at CP0; this file decides WHAT goes
// into it and src/service/review_writer.js decides where it lands.
//
// DRAFTS ARE NOT IN THE FILE (R7). A draft is the reviewer mid-sentence. They
// are durable in the log and they are on the reviewer's rail, and they do not
// reach an agent at all, so they are withheld from the projection rather than
// labelled inside it. Ranked test 20 is this rule with its positive control.
//
// HOW THE LOG BECOMES ITEMS is src/server/store/review-fold.ts, and
// docs/ongoing/code/server-store.md says why.
//
// Node-only. Not in the layer bundle.

"use strict";

var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");
var protocol = require("../shared/protocol.js");
var record = require("../shared/record.js");
var reviewFormat = require("../shared/review_format.js");
var pageRoutes = require("./page_routes.js");
var reviewWriter = require("./review_writer.js");
var stateDir = require("./state_dir.js");
var reviewFold = require("../server/store/review-fold.ts");
var replies = require("./replies.js");
var handledCheck = require("./handled_check.js");
var agentSessions = require("./agent_sessions.js");

var F = record.FIELD;

var createFold = reviewFold.createFold;
var foldEvents = reviewFold.foldEvents;
var itemsOf = reviewFold.itemsOf;
var continuesFold = reviewFold.continuesFold;

function actionableItems(items) {
  return items.filter(function (item) {
    return !record.isDraft(item);
  });
}

function sourceHintOf(state) {
  return state.sourcePath ? { known: true, path: state.sourcePath } : null;
}

/**
 * Source hints that name a gone file, as {gone path: the file now}, so
 * review.json sends the agent to the file that is there: a removed worktree's
 * main copy (spec 20261015.01 R10), or the new file a moved page pairs with
 * (spec 20261017.01 R3). `movedPathFor` is the helper's lookup, and it judges
 * "gone": a file left as a link out of its site is gone though it opens.
 * Undefined when nothing moved.
 */
function movedHintsOf(items, reviewHint, movedPathFor) {
  if (typeof movedPathFor !== "function") return undefined;
  var out = {};
  var any = false;
  var seen = {};
  function consider(hint) {
    var hinted = hint && typeof hint === "object" ? hint.path : hint;
    if (typeof hinted !== "string" || !hinted || seen[hinted]) return;
    seen[hinted] = true;
    var copy = null;
    try { copy = movedPathFor(hinted); } catch (err) { copy = null; }
    if (typeof copy === "string" && copy) {
      out[hinted] = copy;
      any = true;
    }
  }
  items.forEach(function (item) { consider(item[F.SOURCE_HINT]); });
  consider(reviewHint);
  return any ? out : undefined;
}

/**
 * The file on disk behind every linked page an item was made on, as
 * {page path: real path or null}.
 *
 * `linkedFileFor` is the helper's mount lookup (static_servers.linkedFileForPage
 * bound to one review), so the file an agent is told to edit comes from the
 * helper and never from the page (spec 20260922.02, requirement 6). With no
 * lookup every linked page maps to null, which review_format reads as unknown.
 */
function linkedFilesOf(items, linkedFileFor) {
  var out = {};
  items.forEach(function (item) {
    var pagePath = item[F.PAGE_PATH];
    if (!reviewFormat.isLinkedPage(pagePath)) return;
    if (Object.prototype.hasOwnProperty.call(out, pagePath)) return;
    var file = null;
    if (typeof linkedFileFor === "function") {
      try { file = linkedFileFor(pagePath); } catch (err) { file = null; }
    }
    out[pagePath] = typeof file === "string" && file ? file : null;
  });
  return out;
}

/**
 * The whole `review.json` body for a fold, wherever that fold got to.
 *
 * The route adds `seq`; nothing else is added anywhere, so what an agent reads
 * off disk and what the library reads over the wire are the same object.
 *
 * @param {string} reviewId
 * @param {object} state a fold, from createFold() plus foldEvents()
 * @returns {object} the review data projection
 */
function projectFold(reviewId, state, options) {
  var opts = options || {};
  return reviewFormat.projectReview({
    id: reviewId,
    started_at: state.times.started_at,
    ended_at: state.times.ended_at,
    agent_session_id: state.times.agent_session_id,
    notes: state.times.notes === true,
    generated_at: opts.generated_at || undefined,
    items: actionableItems(itemsOf(state)),
    source_hint: sourceHintOf(state),
    moved_hints: movedHintsOf(actionableItems(itemsOf(state)), sourceHintOf(state), opts.movedPathFor),
    linked_files: linkedFilesOf(actionableItems(itemsOf(state)), opts.linkedFileFor),
    // Stable addresses: old page-server origins group with the page's site.
    origin_aliases: opts.originAliases || undefined
  });
}

/**
 * The whole `review.json` body for one review, folded from the top.
 *
 * @param {string} reviewId
 * @param {object[]} events every event for that review, in seq order
 * @returns {object} the review data projection
 */
function project(reviewId, events, options) {
  var opts = options || {};
  var state = foldEvents(createFold(), events, { onDropped: opts.onDropped });
  return projectFold(reviewId, state, opts);
}

/** The projection as the bytes that go on disk. */
function stringify(projection) {
  return reviewFormat.stringifyReview(projection);
}

// ---------------------------------------------------------------------------
// Writing it out
// ---------------------------------------------------------------------------

/**
 * Regenerate `review.json` from the log, from the top, atomically.
 *
 * The projector does not call this any more: it keeps a fold per watched review
 * and writes from that instead, so an 84 MB log is not parsed from byte zero
 * every time one comment changes. This stays as the from-the-top path for a
 * caller holding no fold state, and as the thing the equivalence tests compare
 * the incremental fold against.
 *
 * @param {{dir: string, log: object, review: string}} args
 * @returns {{path: string, seq: number, items: number}}
 */
function regenerate(args) {
  var a = args || {};
  if (!a.dir || !a.log || !a.review) throw new Error("projection.regenerate: dir, log and review are all required");
  var events = a.log.read(a.review);
  var projected = project(a.review, events, { onDropped: a.onDropped });
  var written = reviewWriter.writeReviewJson(projected, { dir: a.dir, review: a.review });
  return { path: written, seq: a.log.currentSeq(a.review), items: countItems(projected) };
}

function countItems(projected) {
  return (projected.pages || []).reduce(function (n, page) {
    return n + page.items.length;
  }, 0);
}

// ---------------------------------------------------------------------------
// Keeping it fresh
// ---------------------------------------------------------------------------
//
// One timer per helper, not per review: it is the safety net for inactive
// reviews and direct file readers. Active page polls, status reads, and browser
// event appends call tickReview directly, so ordinary interaction does not pay
// for scanning every accumulated review folder several times a second.
//
// NOTHING IS WATCHED UNTIL SOMEBODY ASKS. The projector used to read every
// review directory on disk on every tick, including the first one, which on a
// machine with 400 accumulated reviews meant 654 MB of logs parsed before the
// helper answered a single request: every restart looked like a hang and every
// page said "helper not available" for minutes. A review joins the watch list
// the first time something asks about it (a page poll, an agent's `lahe status`
// through review.read, a browser event append), which the routes already do. A
// review nobody has asked about since the helper started is left exactly as its
// last rebuild wrote it.
//
// AND A REBUILD READS ONLY WHAT IS NEW. Each watched review keeps its fold (see
// createFold above) and the seq it has folded to. A tick that finds the log has
// moved asks log.since for the events after that cursor and folds those into
// the kept state. The first rebuild after startup still reads the whole log
// once; after that, never.

// How long a review stays on the timer after the last ask about it. A page
// nobody looks at speaks every five minutes and a loaded machine makes that
// later, so this is far past both: leaving is for what nobody has open.
var WATCH_KEEP_MS = 60 * 60 * 1000;

function createProjector(options) {
  var opts = options || {};
  if (!opts.dir) throw new Error("createProjector: dir is required");
  if (!opts.log) throw new Error("createProjector: log is required");
  var dir = opts.dir;
  var log = opts.log;
  var intervalMs = typeof opts.intervalMs === "number" ? opts.intervalMs : protocol.REPLY_POLL.INTERVAL_MS;
  // The folder asks what an item looks like right now once per reply line it
  // accepts, and its own default answer is to fold the whole log again for each
  // one. It gets the kept fold instead, caught up first so the answer is exactly
  // as current as a fresh read would have been: the line before this one may
  // have appended a reply.folded event, and a stale fold would judge this line
  // against the wrong revision.
  // The built page, as the answer to "did that handled change actually land".
  // It owns the re-render trigger too, so a line appended in the same breath as
  // the source edit is judged against the render that edit produces.
  var checker = opts.handledCheck || handledCheck.createHandledCheck({ dir: dir, log: log });
  var folder =
    opts.folder ||
    replies.createReplyFolder({
      dir: dir,
      log: log,
      items: function (reviewId) {
        return itemsOf(catchUp(reviewId).fold);
      },
      pageShows: function (reviewId, item) {
        return checker.pageShows(reviewId, item);
      }
    });

  // The clock and the "is it still open" question, for leaving the watch list.
  var nowMs = typeof opts.now === "function" ? opts.now : Date.now;
  var wanted = typeof opts.wanted === "function" ? opts.wanted : function () { return false; };

  // review id -> {fold, seq}, least recently asked about first. A review here is
  // watched, unless it is only `passing` (foldOnce) and leaves with that look.
  // `fold` is the kept fold state and `seq` is the
  // log's high-water mark at the last write, which is the "has anything moved"
  // check. They are not the same number: `fold.seq` is the highest seq folded,
  // and `seq` is what the log said the last time this review was written.
  var watched = new Map();
  // review id -> a hash of the bytes this process last wrote to its review.json.
  // It outlives the watch, so looking at a review again does not rewrite a file
  // that already says the same.
  var written = new Map();
  var timer = null;
  var counters = { ticks: 0, folds: 0, writes: 0, skips: 0, dropped: 0 };
  // event_id of every malformed item event already reported, so a drop is logged
  // once rather than on every regenerate that re-reads the same log (NEW-5).
  var droppedSeen = Object.create(null);

  function reportDropped(reviewId, event, reason) {
    var key = event && event[protocol.EVENT_FIELD.EVENT_ID];
    if (key && droppedSeen[key]) return;
    if (key) droppedSeen[key] = true;
    counters.dropped += 1;
    log.helperLog(
      "review " +
        reviewId +
        ": dropped a malformed item event " +
        JSON.stringify(key || "(no event_id)") +
        ": " +
        reason
    );
  }

  /**
   * The helper's mount lookup for one review's linked pages: the registry's
   * site mounts and linked files (page_routes.linkedFileForPage).
   */
  function linkedLookup(reviewId) {
    return function (pagePath) {
      return pageRoutes.linkedFileForPage(dir, reviewId, pagePath);
    };
  }

  /**
   * Where a gone source hint's file is now, or null: a removed worktree's main
   * copy, else the review's own pair for a page that moved. A file that is
   * there is asked about only as a pair, which a link out of its site can be.
   */
  function movedPathOf(reviewId, file) {
    var real = null;
    try { real = fs.realpathSync.native(file); } catch (err) { real = null; }
    if (!real) {
      var copy = pageRoutes.movedCopyOf(dir, file);
      if (copy) return copy;
    }
    // A file that is there by its own spelling, with no link on the way, is
    // inside any root that holds it: not gone, and no meta is read for it.
    if (real && real === path.resolve(file)) return null;
    var meta = null;
    try { meta = JSON.parse(fs.readFileSync(stateDir.metaPath(dir, reviewId), "utf8")); } catch (err) { meta = null; }
    if (!meta || typeof meta !== "object") return null;
    return pageRoutes.movedFileOf(dir, Object.assign({}, meta, { id: reviewId }), file);
  }

  /** What a projection of this review is built with, beyond its events. */
  function projectOptions(reviewId) {
    return {
      linkedFileFor: linkedLookup(reviewId),
      originAliases: pageRoutes.aliasMap(dir),
      movedPathFor: function (file) { return movedPathOf(reviewId, file); }
    };
  }

  /** The kept fold for a review, minted the first time it is asked for. */
  function entryFor(reviewId) {
    var entry = watched.get(reviewId);
    if (!entry) {
      entry = { fold: createFold(), wroteAt: -1, started: false, epoch: -1, askedAt: nowMs(), passing: false };
      watched.set(reviewId, entry);
    }
    return entry;
  }

  /** Somebody asked about this review: it is watched for WATCH_KEEP_MS from now. */
  function asked(reviewId) {
    var entry = entryFor(reviewId);
    entry.askedAt = nowMs();
    entry.passing = false;
    watched.delete(reviewId);
    watched.set(reviewId, entry);
  }

  /**
   * Drop what nobody has asked about for WATCH_KEEP_MS and nobody has open, with
   * its kept fold. The next ask folds it from the log again, replies written in
   * between included. The map is in the order of the asks, so this looks at the
   * reviews that leave and one more, however many there are.
   */
  function letGo() {
    var now = nowMs();
    var due = [];
    for (var each of watched) {
      if (now - each[1].askedAt < WATCH_KEEP_MS) break;
      due.push(each[0]);
    }
    due.forEach(function (reviewId) {
      if (!watched.get(reviewId).passing && wanted(reviewId, now)) asked(reviewId);
      else watched.delete(reviewId);
    });
  }

  /**
   * Start watching a review, and write its file once so it exists at all.
   *
   * `wroteAt` of -1 is "this review has never been written", which is not the
   * same as "this review is not being watched": answering a read mints the
   * entry without writing anything. Watching one in that state still has to
   * write the file, or the file an agent opens never appears.
   */
  function watch(reviewId) {
    asked(reviewId);
    var entry = entryFor(reviewId);
    if (entry.wroteAt !== -1) return entry.wroteAt;
    tickReview(reviewId);
    return entry.wroteAt;
  }

  /**
   * Fold everything that has landed since this review's fold last looked.
   *
   * The first pass reads the log whole, the way regenerate does, and so does
   * any pass where the tail cannot be trusted to continue the fold: the log was
   * rewritten under the helper (log.epoch moved), or the events it handed back
   * are not a strictly increasing run. Otherwise the cursor is the fold's own
   * high-water mark and only the tail is read.
   */
  function catchUp(reviewId) {
    var entry = entryFor(reviewId);
    var dropped = function (event, reason) {
      reportDropped(reviewId, event, reason);
    };

    if (entry.started && log.epoch(reviewId) === entry.epoch) {
      var events = log.since(reviewId, entry.fold.seq);
      if (log.epoch(reviewId) === entry.epoch && continuesFold(entry.fold, events)) {
        foldEvents(entry.fold, events, { onDropped: dropped });
        return entry;
      }
    }

    // Start over. The fold is REPLACED rather than added to: folding the whole
    // log on top of a fold that already holds half of it would double the
    // order list and keep items a rewrite removed.
    entry.fold = createFold();
    entry.wroteAt = -1;
    var all = log.read(reviewId);
    entry.epoch = log.epoch(reviewId);
    entry.started = true;
    foldEvents(entry.fold, all, { onDropped: dropped });
    return entry;
  }

  /** The projection's bytes with the one field that changes on every build left out. */
  function comparableBytes(projected) {
    return stringify(Object.assign({}, projected, { generated_at: "" }));
  }

  function fileExists(reviewId) {
    try {
      return fs.statSync(stateDir.reviewJsonPath(dir, reviewId)).isFile();
    } catch (err) {
      return false;
    }
  }

  /**
   * Fold a review again when the page a reply is judged against is drawn.
   * Nothing else may ask: a review no page has open is folded once per change
   * to its reply files (summary.js). Once per wait, however many ticks find it.
   */
  var foldingAgain = Object.create(null);
  function foldAgain(reviewId, ready) {
    if (foldingAgain[reviewId]) return;
    foldingAgain[reviewId] = true;
    ready.then(function () {
      delete foldingAgain[reviewId];
      foldOnce(reviewId);
    }).catch(function (error) {
      sayLookFailed(reviewId, error.message);
    });
  }

  function tickReview(reviewId) {
    var entry = entryFor(reviewId);
    // Before the reply fold, so a reply is judged against the item as it stands
    // right now rather than as it stood at the last tick. A reviewer who
    // reworded in between is the whole reason the revision rule exists.
    catchUp(reviewId);
    var summary = folder.fold(reviewId);
    if (summary.pending) foldAgain(reviewId, summary.pending.ready);
    if (summary.accepted.length || summary.rejected.length || summary.refused.length) counters.folds += 1;
    // And again after it, because folding a reply appends reply.folded events
    // that the summary has to carry.
    catchUp(reviewId);

    // THE GATE IS THE FOLD'S OWN SEQ, not the log's high-water mark.
    // log.currentSeq only moves on appends THIS process made, so an event
    // written by anything else was folded into memory and then never reached
    // disk: review.json sat there stale while the helper knew better. The fold
    // has seen whatever is on the file, so it is the honest answer to "has
    // anything changed".
    var seq = log.currentSeq(reviewId);
    if (entry.wroteAt === entry.fold.seq) return { wrote: false, seq: seq };

    // THE SECOND GATE IS THE BYTES. The fold moving is not the same as the
    // file changing: a draft save moves the fold and changes nothing an agent
    // reads, because drafts are withheld. Rewriting the whole file with an
    // fsync for that was the largest write cost a review had (spec
    // 20260922.01, requirement 1). So the projection is compared, without its
    // `generated_at`, against the bytes THIS process last wrote. Comparing the
    // output rather than inspecting event types means no kind of event can
    // ever be skipped by mistake. The baseline is empty when the helper starts,
    // so the first tick always writes (new contract text lands), and a file
    // someone removed is written again.
    var projected = projectFold(reviewId, entry.fold, projectOptions(reviewId));
    var comparable = comparableBytes(projected);
    var hash = crypto.createHash("sha256").update(comparable).digest("base64");
    if (written.get(reviewId) === hash && fileExists(reviewId)) {
      entry.wroteAt = entry.fold.seq;
      counters.skips += 1;
      return { wrote: false, seq: seq, summary: summary };
    }

    reviewWriter.writeReviewJson(projected, { dir: dir, review: reviewId });
    written.set(reviewId, hash);
    entry.wroteAt = entry.fold.seq;
    counters.writes += 1;
    return { wrote: true, seq: seq, summary: summary };
  }

  /**
   * This review's summary and draft count, off the kept fold.
   *
   * The `review.read` route used to answer with its own full read of the log
   * and its own fold, twice: once for the summary and once to count drafts.
   * That made every page load and every `lahe status` on a big review pay the
   * cost the projector had just stopped paying. The fold is brought up to date
   * here rather than assumed current, so this is correct whether or not the
   * caller ticked first.
   *
   * @returns {{projection: object, draft_count: number}}
   */
  function currentProjection(reviewId) {
    var entry = catchUp(reviewId);
    return {
      projection: projectFold(reviewId, entry.fold, projectOptions(reviewId)),
      draft_count: itemsOf(entry.fold).filter(function (item) {
        return item[F.STATE] === record.STATE.DRAFT;
      }).length
    };
  }

  /**
   * The items this review's kept fold holds now, drafts included, in first-seen
   * order. Not an ask: page lookups call this about other reviews, from the
   * timer too, and a tick that renewed what it ticks would never let go.
   */
  function currentItems(reviewId) {
    return itemsOf(catchUp(reviewId).fold);
  }

  /**
   * Fold one review's reply files now, once, without joining the watch list.
   *
   * For a caller that looks at every review: the menu bar's summary, which
   * counts replies on documents no page has open, and a plain `lahe status`.
   * Joining would tick each of them every interval. A review that was not
   * watched before is not watched after. The reply folder keeps its read
   * offsets either way. `answer` is asked for while the fold is still held.
   */
  function foldOnce(reviewId, answer) {
    var entry = watched.get(reviewId);
    if (!entry) entryFor(reviewId).passing = true;
    try {
      var result = tickReview(reviewId);
      return answer ? answer(reviewId) : result;
    } finally {
      entry = watched.get(reviewId);
      if (entry && entry.passing) watched.delete(reviewId);
    }
  }

  function tick() {
    counters.ticks += 1;
    letGo();
    return Array.from(watched.keys()).map(function (reviewId) {
      try {
        var result = tickReview(reviewId);
        delete lookFailed[reviewId];
        return result;
      } catch (err) {
        sayLookFailed(reviewId, String((err && err.message) || err));
        return null;
      }
    });
  }

  // A throw from the timer ends the process, and with it every open review, for
  // one review a full disk would not let it write. The review stays watched, so
  // the next look tries again. It is said once until a look works: the timer
  // comes round every few seconds. The log may be on the same full disk; then
  // it answers "" and the line is still owed.
  var lookFailed = Object.create(null);
  function sayLookFailed(reviewId, message) {
    if (lookFailed[reviewId] === message) return;
    lookFailed[reviewId] = message;
    if (log.helperLog("review " + reviewId + ": could not be read or written, and will be tried again: " + message) === "") {
      delete lookFailed[reviewId];
    }
  }

  function start(reviewIds) {
    (reviewIds || []).forEach(watch);
    if (timer) return timer;
    timer = setInterval(tick, intervalMs);
    if (timer && typeof timer.unref === "function") timer.unref();
    return timer;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    return true;
  }

  return {
    watch: watch,
    tick: tick,
    tickReview: function (reviewId) {
      asked(reviewId);
      return tickReview(reviewId);
    },
    currentProjection: currentProjection,
    currentItems: currentItems,
    foldOnce: foldOnce,
    heldReplies: function (reviewId) { return folder.held(reviewId); },
    start: start,
    stop: stop,
    counters: counters,
    watching: function () {
      return Array.from(watched.keys());
    }
  };
}

// The helper hands this module to the router as deps.projection, and the
// `review.read` route calls project(). The route is a read of the same
// projection the file holds, so a page that reconnects and an agent that opens
// the file are looking at one thing.
//
// A helper that has answered a read for a review is also watching it: the page
// asks on load and on every reconnect, so this is what starts the reply loop in
// an ordinary session. `serve` calls startWatching() with no ids at all, which
// starts the timer and watches nothing, because startup rebuilds nothing.
//
// An agent that appends a reply to a review no page is polling is covered by
// the same door: `lahe reply` writes the line, and `lahe status` reads that
// review through review.read, which calls startWatching for it and then ticks
// it. That is the only thing the old directory walk was carrying.
// ONE PROJECTOR PER STATE DIRECTORY, not one per process. A helper serves one
// directory, so in the product these are the same thing; they stopped being the
// same thing the moment the routes started taking their ANSWER from the
// projector instead of only nudging it. A single cached projector hands the
// second directory the first one's folds, which is an empty review where there
// should be items. The key is the directory because that is what a projector is
// about.
var projectors = Object.create(null);

function attach(deps) {
  if (!deps || !deps.log || !deps.log.dir) return null;
  if (!projectors[deps.log.dir]) {
    projectors[deps.log.dir] = createProjector({
      dir: deps.log.dir,
      log: deps.log,
      now: deps.now,
      wanted: function (reviewId, now) { return stillOpen(deps, reviewId, now); }
    });
  }
  return projectors[deps.log.dir];
}

/**
 * Does somebody still have this review open: a page that has spoken to the
 * helper within WATCH_KEEP_MS (one nobody looks at still beats, slowly), or an
 * agent listening to its session? A monitor reads files and asks the helper
 * nothing, so only this keeps its reviews on the timer.
 */
function stillOpen(deps, reviewId, now) {
  if (!deps.reviews) return false;
  var seen = Date.parse(deps.reviews.lastSeenAt(reviewId) || "");
  if (now - seen < WATCH_KEEP_MS) return true;
  var review = deps.reviews.get(reviewId);
  return !!review && !!review.agent_session_id && !!deps.agentSessions &&
    agentSessions.isListening(deps.agentSessions, review.agent_session_id, now);
}

function startWatching(deps, reviewIds) {
  var projector = attach(deps);
  if (!projector) return null;
  projector.start(reviewIds || []);
  return projector;
}

function tickReview(deps, reviewId) {
  var projector = attach(deps);
  if (!projector) return null;
  return projector.tickReview(reviewId);
}

/**
 * The route's door to the kept fold: this review's summary and draft count
 * without reading the log from the top.
 *
 * Null when there is no projector to ask, which is the signal for the caller to
 * fall back to the from-the-top read rather than to answer with nothing.
 */
function currentProjection(deps, reviewId) {
  var projector = attach(deps);
  if (!projector) return null;
  return projector.currentProjection(reviewId);
}

/** The items the projector's kept fold holds for a review, or null with no projector. */
function currentItems(deps, reviewId) {
  var projector = attach(deps);
  if (!projector) return null;
  return projector.currentItems(reviewId);
}

/** Fold a review's reply files once (projector.foldOnce), or null with no projector. */
function foldOnce(deps, reviewId) {
  var projector = attach(deps);
  if (!projector) return null;
  return projector.foldOnce(reviewId);
}

/** currentProjection for a caller looking at every review: replies folded, nothing watched after. */
function readOnce(deps, reviewId) {
  var projector = attach(deps);
  if (!projector) return null;
  return projector.foldOnce(reviewId, projector.currentProjection);
}

/** Answers waiting for a page to be drawn (replies.js held), or none with no projector. */
function heldReplies(deps, reviewId) {
  var projector = attach(deps);
  return projector ? projector.heldReplies(reviewId) : [];
}

module.exports = Object.assign({}, require("../server/store/review-fold.ts"), {
  heldReplies: heldReplies,
  currentItems: currentItems,
  foldOnce: foldOnce,
  readOnce: readOnce,
  stillOpen: stillOpen,
  WATCH_KEEP_MS: WATCH_KEEP_MS,
  projectFold: projectFold,
  project: project,
  stringify: stringify,
  regenerate: regenerate,
  createProjector: createProjector,
  attach: attach,
  startWatching: startWatching,
  tickReview: tickReview,
  currentProjection: currentProjection
});
