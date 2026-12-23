/*
 * read-when: Adding or changing a helper route handler, or when a route answers wrongly or not at all.
 */

// The router: one handler per route in src/shared/protocol.js.
//
// Owner: 1A. The route table is protocol.js's and is never restated here; the
// check at the foot of this file fails at LOAD time if a route has no handler,
// so a route added to the wire cannot quietly go unserved.
//
// FAIL LOUD. A handler that is not built yet throws, naming the task that owns
// it. It never returns an empty 200: a handler that quietly succeeds while doing
// nothing is how a burn-down empties itself while every test stays green.
//
// The checks do not happen here. Every request has already been through
// auth.check (D11, no exceptions) before a handler is reached, and the handler
// receives the review id the check block VERIFIED rather than one it re-reads
// from the request.
//
// Node-only.

"use strict";

var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var record = require("../shared/record.js");
var catalogPage = require("./catalog_page.js");
var pageRoutes = require("./page_routes.js");
var pandoc = require("./pandoc.js");

// How long a reply poll waits for a page pandoc is drawing.
var RENDER_WAIT_MS = 500;

/** A route called without a dependency the helper always passes: a wiring bug. */
function missingDependency(routeName, dependency) {
  var err = new Error("route " + routeName + " needs deps." + dependency + ", which the helper did not pass");
  err.code = "MISSING_DEPENDENCY";
  return err;
}

/**
 * @typedef {object} HandlerRequest
 * @property {string} routeName
 * @property {string} review      the id the check block verified
 * @property {string|null} origin the origin the check block read from the header
 * @property {object} query
 * @property {object|null} body
 * @property {string} requestId
 */

// What the reply poll hands the page.
var POLLED_EVENTS = [protocol.EVENT.REPLY_FOLDED, protocol.EVENT.REPLY_REJECTED, protocol.EVENT.REPLY_SEEN];

var HANDLERS = {
  // Liveness and version only, so `add` can tell a helper that is up from one
  // that is not. No credential, and no review data in the answer.
  health: function (request, deps) {
    return {
      status: 200,
      body: {
        ok: true,
        version: deps.version,
        api: protocol.API_VERSION,
        service_contract: protocol.SERVICE_CONTRACT,
        started_at: deps.startedAt,
        // The last authenticated catalog.list, or null. `lahe session close`
        // reads it to decide whether the Library keeps the helper up. A time,
        // never the token.
        catalog_seen_at: deps.catalog && typeof deps.catalog.seenAt === "function" ? deps.catalog.seenAt() : null
      }
    };
  },

  // The library posts each event as it happens, and re-posts anything it has not
  // seen acknowledged on every reconnect. Both paths land here, and the second
  // one is why the response names exactly which event_ids are on disk.
  "events.append": function (request, deps) {
    // A retired review takes no events, whoever holds its token.
    if (typeof deps.reviews.isRetired === "function" && deps.reviews.isRetired(request.review)) {
      return { status: 410, error: { code: "PROTO_REVIEW_RETIRED", detail: request.review } };
    }
    var body = request.body || {};
    var events = body.events;
    if (!Array.isArray(events)) {
      return {
        status: 400,
        error: { code: "PROTO_BAD_REQUEST", detail: "the body must be {review, events: [event, ...]}" }
      };
    }
    var result = deps.log.append(request.review, events);
    if (deps.projection && typeof deps.projection.tickReview === "function") {
      deps.projection.tickReview(deps, request.review);
    }
    appendWakeLines(request, deps, events, result);
    if (result.rejected.length > 0) {
      deps.log.helperLog(
        "review " +
          request.review +
          ": refused " +
          result.rejected.length +
          " event(s): " +
          result.rejected
            .map(function (entry) {
              return entry.reason;
            })
            .join("; ")
      );
    }
    return {
      status: 200,
      body: {
        // Duplicates are accepted, not errors: the client asked twice and the
        // answer to both is "it is on disk". Idempotence is by event_id.
        accepted: result.accepted.concat(result.duplicates),
        stored: result.accepted,
        duplicates: result.duplicates,
        rejected: result.rejected,
        seq: result.seq
      }
    };
  },

  // The built library, served by the helper so the script line can be one
  // absolute URL that resolves from any folder the page happens to be served
  // out of. UNAUTHENTICATED, and that is deliberate: the bytes are the tool's
  // own public code, identical to the file in the repo, carrying no review
  // data and no token. The exemption is protocol.js's (AUTH.NONE), the same
  // visible way health is exempt, not a branch around the check block.
  //
  // The bytes are read once at serve start (deps.library), so a request is a
  // buffer write and a missing build is a loud failure at startup rather than a
  // 404 a reviewer meets as a page that does nothing.
  "library.get": function (request, deps) {
    if (!deps.library || typeof deps.library.source !== "string") {
      throw missingDependency("library.get", "library");
    }
    return {
      status: 200,
      raw: { contentType: "application/javascript; charset=utf-8", text: deps.library.source }
    };
  },

  // What `add` calls for a review this helper ALREADY HOLDS.
  //
  // Without it, `add` had to stop the helper to write to such a review (two
  // writers on one events.jsonl is the thing being avoided), disconnecting the
  // page every time add ran. So the writes come here instead and the helper,
  // the single writer, applies them itself. `add` now only writes to disk when
  // NO helper is answering.
  //
  // Everything here is idempotent: registering an origin twice is a no-op, and
  // a repeated source hint is one more page.visited event, which the projector
  // folds onto the same page group.
  //
  // THE ORIGINS ARE VALIDATED, and this route is deliberately narrower than
  // `add` writing meta.json on disk. Origins arrive in the BODY here, so a
  // script running on a page the review already allows could read the token off
  // the script tag and post any origin it liked, collapsing the token-plus-
  // origin pair into the token alone. Only what `add` legitimately sends passes:
  // the literal "null", and http/https on a loopback host
  // (protocol.isRegisterableOrigin). `add` on disk stays wider because that path
  // is a person typing --origin at a terminal, not a page.
  "review.write": function (request, deps) {
    var body = request.body || {};
    var origins = Array.isArray(body.origins) ? body.origins : [];
    var refused = origins.filter(function (origin) {
      return !protocol.isRegisterableOrigin(origin);
    });
    if (refused.length > 0) {
      return {
        status: 400,
        error: {
          code: "PROTO_BAD_REQUEST",
          detail:
            "refused origin " +
            JSON.stringify(String(refused[0])) +
            ": this route registers only \"null\" and http/https origins on " +
            protocol.LOOPBACK_ORIGIN_HOSTS.join(", ")
        }
      };
    }

    // The cap is the second half: without it a caller may add one legal origin
    // at a time forever, and an allowlist nobody can read at a glance is not an
    // allowlist. Counted against what the review already holds, so a repeat of
    // an origin already registered never trips it.
    var held = deps.reviews.get(request.review);
    var heldOrigins = held && Array.isArray(held.origins) ? held.origins : [];
    var wouldHold = heldOrigins.slice();
    origins.forEach(function (origin) {
      if (wouldHold.indexOf(origin) === -1) wouldHold.push(origin);
    });
    if (wouldHold.length > protocol.ORIGIN_LIMIT) {
      return {
        status: 400,
        error: {
          code: "PROTO_BAD_REQUEST",
          detail:
            "refused origin " +
            JSON.stringify(String(origins[origins.length - 1])) +
            ": review " +
            request.review +
            " already holds " +
            heldOrigins.length +
            " origins and the limit is " +
            protocol.ORIGIN_LIMIT
        }
      };
    }

    // ADOPTION (LAHE Library, phase 8). A review from before sessions is taken
    // into an agent session, and only when the reviewer's own Library click
    // queued a pick-up of THIS review for THAT session. The review token is
    // readable by scripts on the reviewed page, so the pending request is
    // what keeps a page from moving itself into some agent's drain. A review
    // with a real session is never adopted.
    var adoptedInto = null;
    if (body.adopt_session !== undefined) {
      var into = body.adopt_session;
      var queue = deps.catalogQueue;
      var asked = !!queue && protocol.isSafeId(into) && queue.pendingFor(into, deps.now ? deps.now() : Date.now()).some(function (r) {
        return r.review === request.review && r.action === "pickup";
      });
      var owner = held ? held.agent_session_id : null;
      if (!asked || (owner !== "legacy" && owner !== into)) {
        return {
          status: 409,
          error: {
            code: "PROTO_BAD_REQUEST",
            detail: "refused adopt_session: only a review from before sessions, with a Library pick-up pending for that session"
          }
        };
      }
      deps.reviews.adopt(request.review, into);
      adoptedInto = into;
    }

    var applied = [];
    origins.forEach(function (origin) {
      deps.reviews.registerOrigin(request.review, origin);
      applied.push(origin);
    });

    // The target path, so a rebuilt page that lost its script line can be
    // matched back to this review instead of minting a fourth one.
    var recordedPaths = false;
    if (typeof body.target_path === "string" || typeof body.source_path === "string") {
      deps.reviews.recordPaths(request.review, {
        target_path: typeof body.target_path === "string" ? body.target_path : null,
        source_path: typeof body.source_path === "string" ? body.source_path : null
      });
      recordedPaths = true;
    }

    // `--only`, applied in the narrowing direction and no other. A caller may
    // limit a review to the pages it recorded; nothing here can widen one back
    // out. This route is reachable with the per-review token, which any script
    // on an allowed page can read off the script tag, so "make this review
    // answer for more pages" is precisely the request it must not grant. Same
    // reasoning as the narrower origin rule above.
    var isolated = false;
    if (body.only_recorded_pages === true && typeof deps.reviews.isolate === "function") {
      isolated = deps.reviews.isolate(request.review);
    }

    // The source hint rides a page.visited event, the one event in the closed
    // vocabulary that carries page facts, so the projector puts it on that
    // page's group header. The event is minted HERE: the helper owns the log.
    var recordedSource = false;
    if (typeof body.source_hint === "string" && body.source_hint) {
      deps.log.append(request.review, [
        protocol.newEvent({
          event: protocol.EVENT.PAGE_VISITED,
          event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
          review: request.review,
          page_path: typeof body.page_path === "string" && body.page_path ? body.page_path : null,
          page_seq: 1,
          source_hint: body.source_hint
        })
      ]);
      recordedSource = true;
    }

    // `lahe write`'s notes marker, the same way: accepted only as true
    // (protocol.acceptsNotesFlag), and it can never widen anything. It is set
    // when a review is created, so here it only reports whether this one is.
    var notes = false;
    if (protocol.acceptsNotesFlag(body) && typeof deps.reviews.isNotes === "function") {
      notes = deps.reviews.isNotes(request.review);
    }

    return {
      status: 200,
      body: {
        origins: applied,
        recorded_source: recordedSource,
        recorded_paths: recordedPaths,
        only_recorded_pages: isolated,
        adopted_into: adoptedInto,
        notes: notes,
        seq: deps.log.currentSeq(request.review)
      }
    };
  },

  // The projection the library reconciles against on load and on every
  // reconnect. 3A owns the projector; this is its one call site.
  //
  // It is the SAME projection the agent reads off disk, with `seq` added, so a
  // reconnecting page and an agent opening review.json are looking at one
  // thing. Answering a read also puts the review under the projector's watch,
  // which is what starts the reply loop in an ordinary session: the page asks
  // on load and on every reconnect.
  "review.read": function (request, deps) {
    if (!deps.projection || typeof deps.projection.project !== "function") {
      throw missingDependency("review.read", "projection");
    }
    // `once=1` is a caller looking at every review (a plain `lahe status`):
    // the same answer, and the review does not join the timer's list for it.
    var once = request.query.once === "1" && typeof deps.projection.readOnce === "function"
      ? deps.projection.readOnce(deps, request.review)
      : null;
    if (!once && typeof deps.projection.startWatching === "function") {
      deps.projection.startWatching(deps, [request.review]);
    }
    if (!once && typeof deps.projection.tickReview === "function") {
      deps.projection.tickReview(deps, request.review);
    }
    // An answer whose page is being drawn cannot be judged yet. The same short
    // wait as the reply poll, so on a quiet machine the drain that follows a
    // reply hears the verdict. Past it, the item is named as answered below.
    var held = typeof deps.projection.heldReplies === "function" ? deps.projection.heldReplies(deps, request.review) : [];
    if (held.length && !request.waited) {
      return pandoc.settled(RENDER_WAIT_MS).then(function () {
        return HANDLERS["review.read"](Object.assign({}, request, { waited: true }), deps);
      });
    }
    // OFF THE PROJECTOR'S KEPT FOLD, not off a second read of the whole log.
    // This route used to read events.jsonl from the top and fold it twice, once
    // for the summary and once to count drafts, on every page load, every
    // reconnect and every `lahe status`. On an 84 MB log that is the cost the
    // projector had just stopped paying, paid again by the reviewer.
    //
    // The count is of items the reviewer is still writing. Drafts are NOT in
    // the projection (R7: they never reach an agent) and that stays true; the
    // fold holds them and the summary withholds them, so the count comes off
    // the fold rather than off another pass.
    var current = once;
    if (!current && typeof deps.projection.currentProjection === "function") {
      current = deps.projection.currentProjection(deps, request.review);
    }
    var projected;
    var draftCount;
    if (current) {
      projected = current.projection;
      draftCount = current.draft_count;
    } else {
      // No projector to ask (a caller that handed in a partial projection
      // module). The from-the-top read is still the right answer, just the
      // expensive one.
      var events = deps.log.read(request.review);
      projected = deps.projection.project(request.review, events);
      draftCount = deps.projection.itemsFrom(events).filter(function (item) {
        return item.state === "draft";
      }).length;
    }
    return {
      status: 200,
      // `page_last_seen_at` is the liveness fact `lahe status` reports: when the
      // reviewer's PAGE last spoke to this helper (reviews.touch counts only
      // requests from the library). It rides this response because status
      // already reads the projection here, and because a number that only means
      // anything while the helper is up should come from the helper.
      body: Object.assign({}, projected, {
        seq: deps.log.currentSeq(request.review),
        page_last_seen_at: deps.reviews.lastSeenAt(request.review),
        // When the helper last put a stripped script line back into this
        // review's page. `lahe status` says it out loud, because a heal means a
        // rebuild landed without the line and somebody may want to know their
        // build strips it.
        last_heal_at:
          typeof deps.reviews.lastHealAt === "function" ? deps.reviews.lastHealAt(request.review) : null,
        draft_count: draftCount,
        // Items answered at this revision whose page is still being drawn. A
        // drain does not hand them back.
        replies_waiting: held
      })
    };
  },

  // The library's reply poll loop. The cursor is a seq, never a timestamp and
  // never a byte offset: two events in one millisecond are ordinary, and a clock
  // that steps backwards would silently skip work.
  // The records the asking page shows (V31, and each page carries its own
  // comments): this review's records on the page's file under any of its
  // addresses, and, read-only under `others`, comments on the file already
  // split into other reviews that answer here. Off the projector's kept fold;
  // drafts never. page_routes.pageRecords holds the rules.
  "records.read": function (request, deps) {
    var review = deps.reviews.get(request.review);
    var items = typeof deps.projection.currentItems === "function"
      ? deps.projection.currentItems(deps, request.review)
      : null;
    if (!items) items = deps.projection.itemsFrom(deps.log.read(request.review));
    var shown = review
      ? pageRoutes.pageRecords(deps.dir, review, request.origin || null, request.query.page_path || null, items)
      : { records: [], others: [] };
    return {
      status: 200,
      body: { records: shown.records, others: shown.others, seq: deps.log.currentSeq(request.review) }
    };
  },

  "replies.poll": function (request, deps) {
    // Once per request, for both the activity stamp and the liveness answer.
    var owner = ownerSessionOf(request, deps);
    if (deps.projection && typeof deps.projection.tickReview === "function") {
      // A fold that accepted a line means the owning agent just appended a
      // reply. That is session activity, the same way running the drain command
      // is, and it is what keeps the rail from calling a mid-batch agent absent.
      noteReplyActivity(deps, deps.projection.tickReview(deps, request.review), owner);
    }
    var since = numberOr(request.query.since, 0);
    // Replies, and the reviewer's read marks: a reply.seen another browser
    // posted is how this page's "1 new" clears too. The page adopts one only
    // when it names the reply its record holds now.
    // The page's own origin rides along: on a stable address it is what names
    // the site, and so the file, the page was served from.
    var pagePath = request.query.page_path || null;
    var origin = request.origin || null;
    var targetMtime = deps.reviews.targetMtime(request.review, pagePath, origin);
    // A changed document pandoc is drawing right now. On a quiet machine it is
    // done in a moment, and answering then saves the page a whole poll, which
    // is 30 seconds in a window nobody is typing in. Once, and well inside the
    // time a page gives a request.
    if (!request.waited && pandoc.busy() && deps.reviews.pageIsBehind(request.review, pagePath, origin)) {
      return pandoc.settled(RENDER_WAIT_MS).then(function () {
        return HANDLERS["replies.poll"](Object.assign({}, request, { waited: true }), deps);
      });
    }
    var events = deps.log.since(request.review, since).filter(function (event) {
      return POLLED_EVENTS.indexOf(event[protocol.EVENT_FIELD.EVENT]) !== -1;
    });
    return {
      status: 200,
      // `target_mtime` is R36's refresh trigger for a static page: when the
      // agent rebuilds the reviewed file, this number changes and the library
      // reloads the page itself. Null when the review has no recorded path or
      // the file is not there, or while its new render is not ready, which the
      // library reads as "nothing to say".
      body: {
        events: events,
        seq: deps.log.currentSeq(request.review),
        target_mtime: targetMtime,
        // CAN THE SOURCE BEHIND THIS PAGE HOLD A data-lahe-id AT ALL? The
        // browser cannot work this out: a Markdown review renders to HTML, so
        // the page's own path says .html while the file an agent edits is .md
        // with nowhere to put an attribute. Only the helper knows the source,
        // so only the helper can answer, and it answers with the same function
        // review.json's region.stamp_carriable is written from. Without it the
        // page check reopened every handled edit of every Markdown review once,
        // asking for an id that source could never carry (2026-09-14).
        stamp_carriable: record.pageCanCarryStamp({
          path: request.query.page_path || null,
          source_hint: typeof deps.reviews.sourcePath === "function" ? deps.reviews.sourcePath(request.review) : null
        }),
        // GROUND TRUTH ABOUT THE AGENT, not the agent's claim about itself. The
        // rail used to show what a chat said it was doing, which is how "the
        // monitor is running" sat over seven unanswered items. Every field here
        // comes from a file the monitor or a lahe command wrote.
        agent_liveness: agentLiveness(request, deps, owner)
      }
    };
  },

  // D5's second window, for the shape the browser cannot refuse on its own: two
  // windows in storage-separate contexts cannot see each other, so the helper is
  // the only thing that can tell them apart.
  "window.claim": function (request, deps) {
    var body = request.body || {};
    if (typeof body.window_id !== "string" || !body.window_id) {
      return {
        status: 400,
        error: { code: "PROTO_BAD_REQUEST", detail: "the body must be {review, window_id, takeover}" }
      };
    }
    var outcome = deps.reviews.claimWindow(request.review, {
      window_id: body.window_id,
      // Possession proof of the CURRENT holder. The route passes it through; the
      // registry decides. A refusal returns no secret and no holder id.
      session_secret: typeof body.session_secret === "string" ? body.session_secret : undefined,
      takeover: body.takeover === true,
      // Nobody is looking at this window, so its heartbeat is about to slow
      // down. A boolean and nothing else; the registry owns what it buys.
      quiet: body.quiet === true,
      // The page's own tag, so a page whose grant was lost in a stall is given
      // that grant again rather than refused by it. The registry checks it.
      claim_nonce: typeof body.claim_nonce === "string" ? body.claim_nonce : undefined
    });
    return {
      status: outcome.granted ? 200 : protocol.statusFor("PROTO_SECOND_WINDOW"),
      body: outcome
    };
  },

  // The holder's goodbye. It is deliberately forgiving: a release for a review
  // nobody holds, or one carrying the wrong secret, is a no-op that answers 200
  // rather than an error. This arrives from a page that is going away, often on
  // a keepalive request nobody will ever read the answer to, so there is nothing
  // useful to tell and nobody to tell it to. The `released` flag is the truth
  // for whoever is listening.
  "window.release": function (request, deps) {
    var body = request.body || {};
    var outcome = deps.reviews.releaseWindow(request.review, {
      session_secret: typeof body.session_secret === "string" ? body.session_secret : undefined
    });
    return { status: 200, body: outcome };
  },

  // The reviewer chose End review on the rail. The review is archived, never
  // truncated: outstanding work stays in the log where it can still be read.
  "review.end": function (request, deps) {
    if (!deps.projection || typeof deps.projection.itemsFrom !== "function") {
      throw missingDependency("review.end", "projection");
    }
    // BEFORE the archive, not after. endReview drops the review's holder record,
    // and that record is where the owning agent session is named, so asking
    // afterwards returns null and the wake line goes nowhere.
    var owner = ownerSessionOf(request, deps);
    var ended = deps.reviews.endReview(request.review);
    var woke = wakeOnReviewEnd(deps, request.review, owner);
    // WHAT IS STILL OPEN, not how big the log is. This counted every line in
    // events.jsonl, so a ten-comment review reported hundreds and the number
    // meant nothing to whoever read it. Ready items are the outstanding work by
    // the projection's own vocabulary, the same one `lahe status` lists with.
    // Drafts are deliberately not counted here: they reach no agent, so they
    // are not work anybody kept.
    var outstanding = deps.projection.itemsFrom(deps.log.read(request.review)).filter(function (item) {
      return item.state === record.STATE.READY;
    }).length;
    return { status: 200, body: { ended_at: ended.ended_at, outstanding_kept: outstanding, woke: woke } };
  }
};

function numberOr(value, fallback) {
  var parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// ---------------------------------------------------------------------------
// The wake feed and the liveness answer
// ---------------------------------------------------------------------------

/** Which agent session owns this review, or null when nothing can say. */
function ownerSessionOf(request, deps) {
  if (!deps.reviews || typeof deps.reviews.get !== "function") return null;
  var held = deps.reviews.get(request.review);
  var owner = held && typeof held.agent_session_id === "string" ? held.agent_session_id : null;
  // "legacy" is the synthetic id for reviews made before sessions existed. It
  // has no directory and therefore no feed and no heartbeat.
  if (!owner || owner === "legacy" || !protocol.isSafeId(owner)) return null;
  return owner;
}

/**
 * One wake line per READY TRANSITION, appended where the events land.
 *
 * TRANSITION-BASED IS THE WHOLE POINT. A reviewer typing sends a stream of
 * item.content events and none of them is a wake: only item.ready is. So a
 * burst of typing appends nothing and costs no agent a turn.
 *
 * TWO EVENTS ARE READY TRANSITIONS, NOT ONE. item.ready is the first time an
 * item becomes work. item.reopened is the reviewer saying "this is not done"
 * about an item an agent already answered, and the projector treats it as ready
 * exactly like the first one. It used to append no wake line, so reopening an
 * item was silent: the item showed up in the next drain and nowhere else, and a
 * host waiting on the feed waited forever.
 *
 * IDEMPOTENT ON REPLAY. The library re-posts anything it has not seen
 * acknowledged, so the same item.ready arrives again after a reconnect. Only
 * events in `result.accepted` are ones the log had not already stored, so a
 * replay walks straight past this. The feed's own (review, item, rev) dedupe is
 * the second belt, and a reopen carries a new rev, so it is a line of its own
 * rather than a duplicate of the first ready.
 */
var WAKE_EVENTS = [protocol.EVENT.ITEM_READY, protocol.EVENT.ITEM_REOPENED];

function appendWakeLines(request, deps, events, result) {
  if (!deps.agentSessions || typeof deps.agentSessions.wake !== "object" || !deps.agentSessions.wake) return 0;
  var stored = {};
  (result.accepted || []).forEach(function (id) { stored[id] = true; });
  var owner = ownerSessionOf(request, deps);
  if (!owner) return 0;
  var appended = 0;
  events.forEach(function (event) {
    if (!event || typeof event !== "object") return;
    if (WAKE_EVENTS.indexOf(event[protocol.EVENT_FIELD.EVENT]) === -1) return;
    if (!stored[event[protocol.EVENT_FIELD.EVENT_ID]]) return;
    var item = event[protocol.EVENT_FIELD.ITEM];
    if (!item) return;
    try {
      var line = deps.agentSessions.wake.appendWork({
        session: owner,
        review: request.review,
        item: item,
        rev: event[protocol.EVENT_FIELD.REV]
      });
      if (line) appended += 1;
    } catch (err) {
      // A feed that cannot be written must not fail the reviewer's post. The
      // work is already durable in events.jsonl; the wake is the convenience.
      if (deps.log && typeof deps.log.helperLog === "function") {
        deps.log.helperLog("review " + request.review + ": could not append to the wake feed: " + err.message);
      }
    }
  });
  return appended;
}

/**
 * One wake line when the reviewer ends a review.
 *
 * The contract tells every agent that ending a review wakes it. Nothing wrote
 * this line, so that sentence was false and the review ended in silence. The
 * agent's own account of the failure is the clearest statement of it: the
 * session still read as open and listening, the review drained to zero ready
 * items, and zero ready is indistinguishable from an agent that is simply
 * caught up.
 *
 * Same failure posture as appendWakeLines: a feed that cannot be written must
 * not fail the reviewer's press. The archive is already durable in events.jsonl
 * and ended_at is already in review.json; the wake is what makes them timely.
 *
 * @returns {boolean} whether a line was appended (false when the review has no
 *   owning session, already had one, or the feed refused the write)
 */
function wakeOnReviewEnd(deps, reviewId, owner) {
  if (!owner) return false;
  if (!deps.agentSessions || typeof deps.agentSessions.wake !== "object" || !deps.agentSessions.wake) return false;
  if (typeof deps.agentSessions.wake.appendReviewEnded !== "function") return false;
  try {
    return !!deps.agentSessions.wake.appendReviewEnded(owner, reviewId);
  } catch (err) {
    if (deps.log && typeof deps.log.helperLog === "function") {
      deps.log.helperLog("review " + reviewId + ": could not append the end line to the wake feed: " + err.message);
    }
    return false;
  }
}

/** A reply the agent appended is session activity; record it as such. */
function noteReplyActivity(deps, tick, owner) {
  if (!tick || !tick.summary || !Array.isArray(tick.summary.accepted) || tick.summary.accepted.length === 0) return false;
  if (!deps.agentSessions || typeof deps.agentSessions.touchActivity !== "function") return false;
  if (!owner) return false;
  deps.agentSessions.touchActivity(owner);
  return true;
}

// One entry per review, per helper. The reply poll runs about once a second per
// open page, and it used to re-read the whole event log and re-project it every
// time to count three items. A projection is a pure function of the log, so the
// log's current seq is a complete cache key: same seq, same answer, and seq is
// already in memory (the log's own load()).
//
// Keyed on the deps object rather than module-level, so two helpers (or two
// tests) on one review id never read each other's counts, and a helper that
// goes away takes its cache with it.
var workCaches = new WeakMap();

function workCacheFor(deps) {
  var cache = workCaches.get(deps);
  if (!cache) {
    cache = Object.create(null);
    workCaches.set(deps, cache);
  }
  return cache;
}

/**
 * How many ready items nobody has answered, the oldest one's timestamp, and
 * when the newest reply on this review landed.
 *
 * READY AND UNANSWERED IS RECORD.JS'S DEFINITION, not a second one spelled in
 * raw strings here. The rail's count and `lahe status`'s item list have to be
 * counting the same items.
 *
 * THE AGE IS THE LAST TRANSITION, not the first. An item the reviewer reopened
 * this minute carries a card_first_created_at from hours ago, and reporting that
 * made the
 * rail say "oldest item 4h" about work that became work four seconds ago.
 * reviewer_last_changed_at is when it last became something an agent has to
 * answer.
 */
function unansweredWork(request, deps) {
  var out = { unanswered: 0, oldest: null, oldestItem: null, lastReplyAt: null };
  if (!deps.projection || typeof deps.projection.project !== "function") return out;

  var cache = workCacheFor(deps);
  var seq = null;
  try {
    seq = deps.log.currentSeq(request.review);
  } catch (err) {
    seq = null;
  }
  var cached = cache[request.review];
  if (cached && seq !== null && cached.seq === seq) return cached.work;

  var projected;
  try {
    // The same kept fold `review.read` answers from. This runs on the reply
    // poll, several times a second per open page, so a full read here was the
    // other half of the same bill.
    var current =
      typeof deps.projection.currentProjection === "function"
        ? deps.projection.currentProjection(deps, request.review)
        : null;
    projected = current
      ? current.projection
      : deps.projection.project(request.review, deps.log.read(request.review));
  } catch (err) {
    return out;
  }
  ((projected && projected.pages) || []).forEach(function (page) {
    (page.items || []).forEach(function (item) {
      // WHEN THE AGENT LAST SAID ANYTHING ON THIS REVIEW, over every item rather
      // than only the waiting ones: this is the number the rail turns into
      // "agent replied 40s ago", and an answered item is exactly where a reply
      // lives. The thread carries the older rounds, so a long exchange does not
      // lose its most recent reply to an archive.
      noteReplyTime(out, item[record.FIELD.REPLY]);
      (item[record.FIELD.THREAD] || []).forEach(function (round) {
        noteReplyTime(out, round && round.agent);
      });
      if (!record.isUnansweredReady(item)) return;
      out.unanswered += 1;
      // These are PROJECTED items, so the names are the projection's: when an
      // agent could first have seen this wording (waiting_since, which is the
      // reviewer's change or the helper taking it in, whichever is later), then
      // the reviewer's change, then the card's first-created time.
      //
      // A HELD COMMENT WAITS FROM ITS RELEASE, NOT ITS COMMIT. Ken held his
      // comments through 45 minutes of work, released them all, and the rail
      // said nothing had come back on them at once: the clock ran from when he
      // committed each one, which was before any agent could have seen it
      // (board row LAHE-held-release-waiting-clock). The same holds for an
      // event stuck behind an unreachable helper.
      //
      // AN ITEM THE HANDLED CHECK HELD OPEN IS DATED FROM THE REPLY. It is
      // unanswered work, so it belongs in the count above, but nobody has been
      // silent on it: the agent answered and the answer did not land on the
      // page. Dating it from the reviewer's edit would make the rail say
      // nothing has come back for an hour on a card that shows what the agent
      // said, and eventually offer to take the work elsewhere.
      var at =
        (item.handled_not_on_page === true && item[record.FIELD.REPLY] && item[record.FIELD.REPLY].at) ||
        item.waiting_since ||
        item.reviewer_last_changed_at ||
        item.card_first_created_at ||
        null;
      if (typeof at === "string" && at && (!out.oldest || at < out.oldest)) {
        out.oldest = at;
        out.oldestItem = item[record.FIELD.ID] || null;
      }
    });
  });
  if (seq !== null) cache[request.review] = { seq: seq, work: out };
  return out;
}

/**
 * @param {string|null} owner the session id, already resolved by the caller.
 *   Resolving it once per request is deliberate: it was being read twice on
 *   every poll, once to stamp activity and once for this.
 */
function noteReplyTime(out, reply) {
  var at = reply && typeof reply.at === "string" ? reply.at : null;
  if (!at) return;
  if (!out.lastReplyAt || at > out.lastReplyAt) out.lastReplyAt = at;
}

function agentLiveness(request, deps, owner) {
  if (!deps.agentSessions || typeof deps.agentSessions.liveness !== "function") return null;
  var work = unansweredWork(request, deps);
  // A review with no agent session (the "legacy" id, from before sessions
  // existed) is reached some other way, so there is no monitor to be missing.
  // Saying "no agent watching" there would be a false alarm about nobody.
  if (!owner) return livenessNone(work);
  var out = deps.agentSessions.liveness(owner, {
    unanswered: work.unanswered,
    oldestUnansweredAt: work.oldest,
    oldestUnansweredItem: work.oldestItem,
    lastReplyAt: work.lastReplyAt
  });
  // `presence` is the Library's answer (listening, working, away), not the
  // rail's. The rail's payload keeps exactly the fields the rail reads.
  if (out) delete out[protocol.AGENT_LIVENESS.FIELD.PRESENCE];
  return out;
}

/**
 * The answer for a review with no agent session: the same shape, and no claim.
 *
 * It still carries the counts and the times, because the reviewer's own work is
 * their own work whoever owns it. It just never says "no agent listening": a
 * review reached some other way has no session to be missing from.
 */
function livenessNone(work) {
  var out = {};
  out[protocol.AGENT_LIVENESS.FIELD.STATE] = work.unanswered > 0
    ? protocol.AGENT_LIVENESS.STATE.WAITING
    : protocol.AGENT_LIVENESS.STATE.NONE;
  out[protocol.AGENT_LIVENESS.FIELD.UNANSWERED] = work.unanswered;
  out[protocol.AGENT_LIVENESS.FIELD.OLDEST_UNANSWERED_AT] = work.oldest;
  out[protocol.AGENT_LIVENESS.FIELD.LAST_REPLY_AT] = work.lastReplyAt;
  out[protocol.AGENT_LIVENESS.FIELD.LISTENING] = null;
  out[protocol.AGENT_LIVENESS.FIELD.MONITOR_AT] = null;
  out[protocol.AGENT_LIVENESS.FIELD.ACTIVITY_AT] = null;
  out[protocol.AGENT_LIVENESS.FIELD.OLDEST_ITEM] = work.oldestItem;
  out[protocol.AGENT_LIVENESS.FIELD.SESSION_ID] = null;
  out[protocol.AGENT_LIVENESS.FIELD.STATE_DIR_FLAG] = false;
  out[protocol.AGENT_LIVENESS.FIELD.NAME] = null;
  return out;
}

// ---------------------------------------------------------------------------
// The Library's routes (LAHE Library, D11 amendment)
// ---------------------------------------------------------------------------
//
// Every request here has passed auth.checkCatalogRequest: the Host, the
// Sec-Fetch-Site value, and for the API routes the Library token, the JSON
// body and the exact Origin. Nothing here reads a review token, and nothing
// here returns an origin to echo, so no catalog response carries CORS.
//
// The page and its assets are Task 1.2's. list, open, star and request are
// Task 2.1's and hand straight to catalog_actions.js, which joins the reader,
// the store, the request queue and the static servers' restart.
var CATALOG_HANDLERS = {
  "catalog.page": function (request, deps) {
    return {
      status: 200,
      catalogRaw: { contentType: "text/html; charset=utf-8", bytes: Buffer.from(catalogPage.renderPage(deps.catalog.token), "utf8") }
    };
  },

  // The asset name is the rest of the path, taken as it arrived: nothing is
  // decoded or resolved. catalogPage.readAsset matches it against a fixed
  // allowlist or returns null, and null is a 404 with no file bytes.
  "catalog.asset": function (request) {
    var name = request.assetName;
    var asset = catalogPage.readAsset(name);
    if (!asset) {
      return { status: 404, error: { code: "PROTO_BAD_REQUEST", detail: "no such Library asset" } };
    }
    return { status: 200, catalogRaw: { contentType: asset.contentType, bytes: asset.bytes } };
  },

  // Every clock is the helper's (deps.now), so a test drives expiry, the
  // sweep and the log line's age by choosing the time.
  "catalog.list": async function (request, deps) {
    var nowMs = deps.now();
    var outcome = await deps.catalogActions.list(nowMs);
    // Only an authenticated list reaches this line (auth.check ran first), and
    // only it counts as the Library being open: `lahe session close` reads the
    // time from health before it stops the helper.
    deps.catalog.markSeen(nowMs);
    return outcome;
  },
  "catalog.open": function (request, deps) {
    return deps.catalogActions.open(request.body || {}, deps.now());
  },
  "catalog.star": function (request, deps) {
    return deps.catalogActions.star(request.body || {}, deps.now());
  },
  "catalog.rename": function (request, deps) {
    return deps.catalogActions.rename(request.body || {}, deps.now());
  },
  "catalog.request": function (request, deps) {
    return deps.catalogActions.request(request.body || {}, deps.now());
  }
};

// ---------------------------------------------------------------------------
// Stable addresses: binding a review to a site
// ---------------------------------------------------------------------------
//
// Every request here has passed auth.checkSiteRequest: a loopback Host, no
// Origin header, the CLI client header, JSON, and the CLI secret. The root is
// taken from the request, never from meta.json, and is realpathed here.

function badSiteRequest(detail) {
  return { status: 400, error: { code: "PROTO_BAD_REQUEST", detail: detail } };
}

function encodeEntry(entry) {
  return String(entry || "").split("/").filter(function (s) { return s.length > 0; }).map(encodeURIComponent).join("/");
}

var SITE_HANDLERS = {
  // Only the owning session retires its review: the same rule add.js's
  // refuseForeign applies. A handoff is `lahe session takeover`, never this.
  "review.retire": function (request, deps) {
    var body = request.body || {};
    if (!protocol.isSafeId(body.review)) return badSiteRequest("review must be a review id");
    if (!protocol.isSafeId(body.session)) return badSiteRequest("session must be an agent session id");
    deps.reviews.ensureKnown(body.review);
    var review = deps.reviews.get(body.review);
    if (!review) return { status: 404, error: { code: "PROTO_UNKNOWN_REVIEW", detail: body.review } };
    if (review.agent_session_id !== body.session) {
      return { status: 403, error: { code: "PROTO_NOT_OWNER", detail: "owned by another agent session" } };
    }
    var done = deps.reviews.retire(review.id, new Date(deps.now()).toISOString());
    return { status: 200, body: { review: done.id, retired_at: done.retired_at } };
  },

  "site.bind": function (request, deps) {
    if (!deps.sites) throw missingDependency("site.bind", "sites");
    var body = request.body || {};
    if (!protocol.isSafeId(body.review)) return badSiteRequest("review must be a review id");
    if (typeof body.root !== "string" || !path.isAbsolute(body.root)) return badSiteRequest("root must be an absolute path");
    if (body.mode !== "folder" && body.mode !== "page-only") return badSiteRequest("mode must be folder or page-only");
    if (body.entry !== undefined && (typeof body.entry !== "string" || body.entry.split("/").some(function (s) { return s.charAt(0) === "."; }))) {
      return badSiteRequest("entry must be a plain path under the root");
    }
    deps.reviews.ensureKnown(body.review);
    var review = deps.reviews.get(body.review);
    if (!review) return { status: 404, error: { code: "PROTO_UNKNOWN_REVIEW", detail: body.review } };
    var root;
    try { root = fs.realpathSync.native(body.root); }
    catch (err) { return badSiteRequest("the root is not there: " + body.root); }
    var bound;
    try {
      bound = deps.sites.bind({ root: root, mode: body.mode, entry: body.entry, mounts: body.mounts, containing: body.containing === true });
    } catch (err) {
      return badSiteRequest(err.message);
    }
    if (Array.isArray(body.linked)) {
      deps.sites.addLinked(bound.name, review.id, body.linked.filter(function (file) {
        return typeof file === "string" && path.isAbsolute(file);
      }));
    }
    // `lahe review` opening another session's review (stamp: false) only
    // gives the file an address: it never re-stamps that review or drops its
    // origins, which are its own session's business.
    if (body.stamp !== false) deps.reviews.stampServedByHelper(review.id, new Date(deps.now()).toISOString());
    // A gone first source whose new file has an address now (spec 20261017.01
    // R5a): `lahe review` recorded the new path before this bind.
    if (body.stamp !== false && typeof deps.reviews.settleFirstSource === "function") deps.reviews.settleFirstSource(review.id);
    // The port the helper has proved: 80 once the port-80 forward is checked,
    // otherwise the pages port (src/service/addresses.js).
    var port = typeof deps.printedPort === "function" ? deps.printedPort()
      : typeof deps.pagesPort === "function" ? deps.pagesPort() : null;
    var origin = typeof port === "number" ? protocol.siteOrigin(bound.name, port) : null;
    deps.log.helperLog("site " + bound.name + (bound.created ? " granted" : " bound") + " for review " + review.id + ": " + root);
    return {
      status: 200,
      body: {
        name: bound.name,
        origin: origin,
        url: origin ? origin + "/" + encodeEntry(typeof bound.entry === "string" ? bound.entry : bound.site.entry) : null,
        root: bound.site.root,
        printed_ending: protocol.PAGES.PRINTED_ENDING
      }
    };
  }
};

// ---------------------------------------------------------------------------
// The menu bar's summary routes
// ---------------------------------------------------------------------------
//
// Every request here has passed auth.checkProofRequest: a loopback Host, no
// Sec-Fetch header, a proof signed with the CLI secret inside the window and a
// nonce not seen in it. The helper signs every answer, errors included
// (src/service/index.js). Neither route is a Library route, and the Library's
// host never reaches them.

function summaryVersionRefused() {
  return {
    status: protocol.statusFor("SUMMARY_VERSION"),
    error: { code: "SUMMARY_VERSION", detail: "this helper answers summary_version " + protocol.SUMMARY_VERSION }
  };
}

var SUMMARY_HANDLERS = {
  "summary.read": function (request, deps) {
    if (!deps.summary) throw missingDependency("summary.read", "summary");
    // ?v= is in the signed path, so the version the app names is proved too.
    if (request.query.v !== String(protocol.SUMMARY_VERSION)) return summaryVersionRefused();
    return { status: 200, body: deps.summary.read() };
  },

  // The address catalog Open would use, found with no hand-off: it never
  // queues a pick-up for an agent. A row only an agent could serve answers
  // url null, and the app opens the Library instead.
  "summary.open": async function (request, deps) {
    var body = request.body || {};
    if (body.summary_version !== protocol.SUMMARY_VERSION) return summaryVersionRefused();
    if (!protocol.isSafeId(body.review)) {
      return { status: 400, error: { code: "PROTO_BAD_REQUEST", detail: "the body must be {review, summary_version}" } };
    }
    var opened = await deps.catalogActions.open({ review: body.review, handoff: false }, deps.now());
    if (opened.error && opened.error.code === "PROTO_NOT_OPENABLE") return { status: 200, body: { url: null } };
    if (opened.error) return opened;
    return { status: 200, body: { url: opened.body && opened.body.url ? opened.body.url : null } };
  }
};

// Every route on the wire has a handler, checked at LOAD rather than at request
// time. A route with no handler is a 500 in front of a reviewer otherwise.
protocol.ROUTES.forEach(function (r) {
  if (typeof HANDLERS[r.name] !== "function") {
    throw new Error("src/service/routes.js has no handler for protocol route " + r.name);
  }
});
protocol.CATALOG_ROUTES.forEach(function (r) {
  if (typeof CATALOG_HANDLERS[r.name] !== "function") {
    throw new Error("src/service/routes.js has no handler for catalog route " + r.name);
  }
});

protocol.SITE_ROUTES.forEach(function (r) {
  if (typeof SITE_HANDLERS[r.name] !== "function") {
    throw new Error("src/service/routes.js has no handler for site route " + r.name);
  }
});

protocol.SUMMARY_ROUTES.forEach(function (r) {
  if (typeof SUMMARY_HANDLERS[r.name] !== "function") {
    throw new Error("src/service/routes.js has no handler for summary route " + r.name);
  }
});

/** Match a method and a pathname to a summary route, or null. */
function matchSummaryRoute(method, pathname) {
  for (var i = 0; i < protocol.SUMMARY_ROUTES.length; i += 1) {
    var r = protocol.SUMMARY_ROUTES[i];
    if (r.path === pathname && r.method === String(method).toUpperCase()) return r;
  }
  return null;
}

/** Is this path one of the summary's, for any method? The preflight refuses them. */
function isSummaryPath(pathname) {
  return protocol.SUMMARY_ROUTES.some(function (r) {
    return r.path === pathname;
  });
}

/** Match a method and a pathname to a site route, or null. */
function matchSiteRoute(method, pathname) {
  for (var i = 0; i < protocol.SITE_ROUTES.length; i += 1) {
    var r = protocol.SITE_ROUTES[i];
    if (r.path === pathname && r.method === String(method).toUpperCase()) return r;
  }
  return null;
}

/** Match a method and a pathname to a route on the wire, or null. */
function matchRoute(method, pathname) {
  for (var i = 0; i < protocol.ROUTES.length; i += 1) {
    var r = protocol.ROUTES[i];
    if (r.path === pathname && r.method === String(method).toUpperCase()) return r;
  }
  return null;
}

/**
 * Match a method and a RAW request path (before any URL normalization) to a
 * catalog route, or null. The raw path is used so that `../` and its encoded
 * forms reach catalog.asset as a name it does not know, rather than being
 * resolved by a URL parser into some other route's path.
 *
 * @returns {{route: object, assetName: string|null}|null}
 */
function matchCatalogRoute(method, rawPath) {
  var pathOnly = String(rawPath || "").split("?")[0];
  var upper = String(method).toUpperCase();
  for (var i = 0; i < protocol.CATALOG_ROUTES.length; i += 1) {
    var r = protocol.CATALOG_ROUTES[i];
    if (r.method !== upper) continue;
    if (r.prefix) {
      if (pathOnly.indexOf(r.path) === 0) return { route: r, assetName: pathOnly.slice(r.path.length) };
    } else if (pathOnly === r.path) {
      return { route: r, assetName: null };
    }
  }
  return null;
}

/**
 * Is this raw path one of the Library's, for any method? The preflight uses it
 * to refuse every catalog path whatever origin asks.
 */
function isCatalogPath(rawPath) {
  var pathOnly = String(rawPath || "").split("?")[0];
  return protocol.CATALOG_ROUTES.some(function (r) {
    return r.prefix ? pathOnly.indexOf(r.path) === 0 : pathOnly === r.path;
  });
}

function handlerFor(name) {
  if (Object.prototype.hasOwnProperty.call(HANDLERS, name)) return HANDLERS[name];
  if (Object.prototype.hasOwnProperty.call(CATALOG_HANDLERS, name)) return CATALOG_HANDLERS[name];
  if (Object.prototype.hasOwnProperty.call(SITE_HANDLERS, name)) return SITE_HANDLERS[name];
  if (Object.prototype.hasOwnProperty.call(SUMMARY_HANDLERS, name)) return SUMMARY_HANDLERS[name];
  throw new Error("unknown route: " + String(name));
}

module.exports = {
  HANDLERS: HANDLERS,
  CATALOG_HANDLERS: CATALOG_HANDLERS,
  SITE_HANDLERS: SITE_HANDLERS,
  SUMMARY_HANDLERS: SUMMARY_HANDLERS,
  handlerFor: handlerFor,
  matchSiteRoute: matchSiteRoute,
  matchSummaryRoute: matchSummaryRoute,
  isSummaryPath: isSummaryPath,
  matchRoute: matchRoute,
  matchCatalogRoute: matchCatalogRoute,
  isCatalogPath: isCatalogPath
};
