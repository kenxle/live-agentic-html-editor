/*
 * read-when: Changing how the layer sends events to the helper and polls for replies, or when comments do not reach the helper or replies do not arrive.
 */

// The sync client, and the reply poll loop.
//
// Owner: 1B. 3A (agent loop) reads replies through this file rather than
// editing it, which is why the poll loop is built here in Phase 1 against
// protocol.js's reply shapes.
//
// Five promises, and each one is a line of code below rather than a paragraph:
//
//  1. POST PER EVENT, on protocol.js's flush policy: browser storage every
//     keystroke (store.js's job), the helper debounced at 750ms of typing idle,
//     and immediately on blur, ready, navigation and unload.
//  2. RE-POST ANYTHING UNACKNOWLEDGED, on reconnect and on the next load. The
//     queue is in browser storage, not in a JS array, so a reload and a kill -9
//     lose nothing.
//  3. RETRY FOREVER, capped backoff, never give up. A stopped helper costs the
//     reviewer nothing and the backlog drains when it returns.
//  4. NEVER BLOCK THE REVIEWER. Nothing here is awaited on the typing path, and
//     every request carries a deadline: A SUSPENDED HELPER ACCEPTS THE SOCKET
//     AND NEVER ANSWERS, which a client written only against a dead helper
//     hangs on forever.
//  5. TELL A CSP REFUSAL FROM A HELPER THAT IS DOWN. Both surface as a rejected
//     fetch with a deliberately opaque error, and they need opposite fixes:
//     one is "start the helper", the other is "this page's policy refuses the
//     connection". The detection is a real SecurityPolicyViolation event on the
//     document naming connect-src, not a guess from the error text.
//  6. TELL AN UNREGISTERED ORIGIN FROM A HELPER THAT IS DOWN, for the same
//     reason: a refused preflight and a dead helper both surface as a plain
//     network error, and one of them is fixed by `lahe add --origin`. After a
//     network-level failure the client asks health (unauthenticated, so no
//     preflight); if health answers, the helper is up and the origin is the
//     problem, and the chip says so with this page's origin in it.
//
// THE SECOND WINDOW, and the case nothing can cover. Shared storage is refused
// by store.js's Web Lock, which works with the helper down. Separate storage
// can only be refused by the helper's session. Separate storage AND no helper
// is refused by nothing, and that is said on the status line as a named limit
// (D5) rather than quietly claimed as covered.
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.sync = factory(
      root.LAHE.protocol,
      root.LAHE.failures,
      root.LAHE.record,
      root.LAHE.overlay,
      root.LAHE.reloadParts,
      root.LAHE.syncParts
    );
  } else {
    module.exports = factory(
      require("../shared/protocol.js"),
      require("../shared/failures.js"),
      require("../shared/record.js"),
      require("./overlay.js"),
      require("./reload_parts.js"),
      require("./sync_parts.js")
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  protocol,
  failures,
  record,
  overlay,
  reloadParts,
  syncParts
) {
  "use strict";

  var STATE = {
    IDLE: "idle",
    IN_FLIGHT: "in_flight",
    RETRYING: "retrying",
    REFUSED: "refused" // a policy refusal. Stops posting; the queue is kept
  };

  // Backoff for the helper being down. Capped, and it never gives up, because
  // the promise is that a stopped helper costs nothing and sync drains when it
  // returns.
  var BACKOFF_MS = [250, 500, 1000, 2000, 5000, 10000, 30000];

  var REQUEST_TIMEOUT_MS = syncParts.REQUEST_TIMEOUT_MS;

  // How many times drainOutbox re-posts before it answers anyway. Each pass
  // sends everything the store holds at that moment, so a second pass only
  // exists for a keystroke that landed while the first was in flight. Three is
  // a bound on a loop that must not spin, never a retry policy: retries are
  // scheduleRetry's, and they keep going forever.
  var DRAIN_ATTEMPTS = 3;

  // THE HELPER GETS REPLACED UNDER A LIVE PAGE. Any command that needs a helper
  // newer than the running one stops it and starts another, and on a day when
  // code is landing that happens several times an hour. For the second or two
  // that takes, this page's requests fail and its heartbeat is answered by a
  // process that has not read the session table yet. Both used to be acted on at
  // once: the page dropped to read-only, which closes every comment box the
  // reviewer has open, and it blamed the page's address for not being
  // registered when the real answer was "wait a moment" (reviews r4915e2d5d632
  // and r929a3d60b3cb, 2026-09-10 and 2026-09-11).
  //
  // So an ambiguous refusal has to REPEAT before the page believes it. Three
  // consecutive misses, retried faster than the heartbeat so the three take
  // about three seconds rather than half a minute. Any answer at all resets the
  // count. The one refusal that is never waited out is a window deposed by an
  // explicit Review here instead: that is a person deciding, not a machine
  // restarting, and it says so on the wire.
  var CLAIM_MISSES_BEFORE_READ_ONLY = 3;
  var CLAIM_RETRY_MS = 1200;

  var OUTAGE_GRACE_MS = syncParts.OUTAGE_GRACE_MS;

  // When the grace runs out just after the page asked something, the question
  // gets this long before no answer counts as silence. A helper that has only
  // just come back, on a busy machine, takes a few seconds to say so.
  var SLOW_ANSWER_MS = 5000;

  // How long the helper has to go on saying it does not know this page's address
  // before the page believes it. It looks on disk for a given review at most
  // once every 3 seconds, so a page opened the moment its review was made can
  // hear "no" for that long.
  var ADDRESS_CONFIRM_MS = 5000;

  // How often the page asks, by the attention it has. review/sync/attention.ts.
  var ATTENTION = syncParts.ATTENTION;
  var POLL_INTERVAL_MS = syncParts.POLL_INTERVAL_MS;
  var VISIBLE_POLL_INTERVAL_MS = syncParts.VISIBLE_POLL_INTERVAL_MS;
  var RETURN_EVENTS = syncParts.RETURN_EVENTS;
  var attentionOf = syncParts.attentionOf;

  /** True when the page does not have focus (visible beside something, or hidden). */
  function isAway(doc) {
    return attentionOf(doc) !== ATTENTION.FOCUSED;
  }

  /** How long until the next reply poll, or null for no poll at all (hidden). */
  function pollIntervalFor(doc) {
    return syncParts.pollIntervalFor(attentionOf(doc));
  }

  // One reading of the wall clock, in one place, so a test that wants to move it
  // has one thing to move.
  function nowMs() {
    return Date.now();
  }

  /**
   * Which failure a refused or failed request really is.
   *
   * Pure, and separate from the client, so the decision can be tested without a
   * browser: the chips point at different fixes, and the wrong one sends a
   * reviewer after the wrong fix for the whole session.
   *
   * @param {{cspRefused?: boolean, status?: number, addressKnown?: boolean, turnedAway?: boolean}} facts
   *   `addressKnown` is what the helper's health answer said about this page's
   *   address, or undefined when it said nothing. `turnedAway` means requests
   *   keep failing at once, not by timing out, with the helper up on both sides
   *   of them: that is a refusal the browser will not let the page read.
   * @returns {string} a failure code from src/shared/failures.js
   */
  function decideFailureCode(facts) {
    var f = facts || {};
    if (f.cspRefused) return "CSP_REFUSED";
    if (f.status === 401) return "SYNC_UNAUTHORIZED";
    if (f.status === 403 || f.addressKnown === false) return "SYNC_ORIGIN_NOT_ALLOWED";
    // The address is named only on the helper's word, never worked out from
    // failures, so what turns every request away is this copy of the page.
    if (f.turnedAway) return "SYNC_UNAUTHORIZED";
    return "HELPER_UNREACHABLE";
  }

  function createSync(options) {
    var opts = options || {};
    var review = opts.review || null;
    var token = opts.token || "";
    var helperOrigin = opts.helperOrigin || protocol.DEFAULT_HELPER_ORIGIN;
    var store = opts.store || null;
    var doc = opts.document || (typeof document !== "undefined" ? document : null);
    var win = opts.window || (typeof window !== "undefined" ? window : null);
    // null is "no network", which a test asks for; only a missing one is the browser's.
    var fetchImpl = opts.fetch !== undefined ? opts.fetch : (typeof fetch === "function" ? fetch.bind(typeof globalThis !== "undefined" ? globalThis : null) : null);
    var onStatus = opts.onStatus || function () {};
    // The helper's answer to "is an agent listening?", raised on the poll that
    // brought it. It rides the SAME channel target_mtime does (replies.poll),
    // for the same reason: a number that only means anything while the helper is
    // up should come from the helper, on a request the page already makes.
    // Raised only on CHANGE, so a calm rail is not repainted every two seconds.
    var onAgentLiveness = opts.onAgentLiveness || function () {};
    var onStampCarriable = opts.onStampCarriable || function () {};
    var onFailure = opts.onFailure || function () {};
    // The mirror of onFailure: a standing failure whose condition ENDED. The
    // rail clears that chip (clear, not dismiss, so the next real failure still
    // gets one). Raised with a failure code, the same vocabulary onFailure uses.
    var onRecovered = opts.onRecovered || function () {};
    var onReplies = opts.onReplies || function () {};
    var onLimit = opts.onLimit || function () {};
    // R36's reload. isBusy answers "is the reviewer mid-work right now?" (boot
    // wires it to the edit session and the open comment boxes); onPageChanged is
    // the moment before the reload, where the rail says so in plain words.
    var isBusy = opts.isBusy || function () { return false; };
    var onPageChanged = opts.onPageChanged || function () {};
    // What the rail is showing, asked for at the last possible moment before
    // the document goes away. A caller with no rail simply does not pass it.
    var railState = typeof opts.railState === "function" ? opts.railState : null;
    // The window-session state machine (D5, findings 1/2/3/12, NEW-2). onRefused
    // fires when this window loses the claim (client lock or helper); the boot
    // layer goes READ-ONLY and shows the refusal panel. onHeld fires only on the
    // TRANSITION out of read-only into holder (a takeover), so boot re-installs
    // the edit and comment handlers it tore down.
    var onRefused = opts.onRefused || function () {};
    var onHeld = opts.onHeld || function () {};

    var state = STATE.IDLE;
    var status = null;
    var started = false;
    var cspRefused = false;
    // The review was retired (410): nothing is posted again on this page.
    var retired = false;
    // Whether the helper answered the last post with an error, and since when
    // posts have had no answer at all. An answer is not silence, however long
    // the words go unstored.
    var lastPostRefused = false;
    var postSilentSince = null;
    var notStoredTimer = null;
    var lastFailure = null;
    // Whether the helper has answered THIS page. null until it has been heard
    // from either way, and it is learnable without a POST: a page with nothing
    // queued never posts, and before this it read "kept in this browser, it will
    // be stored when the helper is back" forever with a healthy helper.
    var helperReachable = null;
    var backoffIndex = 0;
    var debounceTimer = null;
    var retryTimer = null;
    var pollTimer = null;
    // The window session. readOnly gates every write (finding 1); sessionSecret
    // is what proves this window is the holder on a heartbeat (finding 3); the
    // two timers are the holder's heartbeat (finding 2) and the refused window's
    // liveness poll (NEW-2), both stopped in sync.stop (finding 13).
    var readOnly = false;
    var sessionSecret = null;
    // Consecutive heartbeats that were refused or never arrived. Reset by any
    // answer; read only by the heartbeat path (see CLAIM_MISSES_BEFORE_READ_ONLY).
    var claimMisses = 0;
    var claimRetryTimer = null;
    // THE CONNECTION. `gap` is the run of failed requests since the helper last
    // accepted one, or null while all is well; `standing` is the connection
    // chip now up, as a canonical code, or null. Nothing on screen changes for
    // a gap until one is raised: see "What a failed request means" below.
    var gap = null;
    var standing = null;
    // When the first post the helper has not taken was sent, whether it failed
    // or is still waiting. Apart from the gap: a helper can go on answering
    // polls while it takes none of the reviewer's words.
    var postFailingSince = null;
    // When the helper last accepted a request.
    var lastAcceptedAt = 0;
    var heartbeatTimer = null;
    var livenessTimer = null;
    var heartbeatMs = 10000;
    // The slow beat the helper allows while this tab is hidden, or null when the
    // helper never offered one (an older helper, which would call a slow holder
    // gone after its fixed 30 seconds). Learned from every answered claim.
    var quietHeartbeatMs = null;
    // What the last claim this page sent told the helper: quiet or not. The
    // beat only slows down once the helper has been told, never before.
    var toldQuiet = false;
    // THE POLL CHAIN (spec 20260928.01). `attention` is the page's last reading
    // of attentionOf, kept so focus, blur and visibility can tell a change from
    // a repeat. One poll in flight at most, one timer armed at most.
    var attention = ATTENTION.FOCUSED;
    var pollInFlight = false;
    var lastPollAt = 0;
    var firstPollTimer = null;
    var flushing = false;
    // Event id -> true while a post carrying it is in flight. An event is in one
    // post at a time, whoever asks for the next one.
    var sending = Object.create(null);
    // The post that is in flight right now, so a caller who has to know the
    // outbox is EMPTY (End review) can wait on it instead of being told `busy`
    // and posting anyway. Resolved promises are harmless to hold.
    var flushInFlight = null;
    // THE DRAFT FLOOR (spec 20260922.01, requirement 4). Item id -> when this
    // page last posted that item with nothing but drafts queued for it. flush
    // holds such an item back until protocol.FLUSH.DRAFT_FLOOR_MS after that.
    // In memory on purpose: after a reload nothing is known, so anything a
    // previous session left queued is due at once, which is "re-posts on the
    // next load".
    var draftSentAt = Object.create(null);
    // Item id -> true when its latest write is a free-writing run record. Its
    // drafts carry the whole run, so they wait protocol.FLUSH.RUN_DRAFT_FLOOR_MS
    // instead (docs/features/20260928.01_free_writing, Task 2.8).
    var runDraftItems = Object.create(null);
    var onItemRefused = typeof opts.onItemRefused === "function" ? opts.onItemRefused : function () {};
    var requests = syncParts.createRequests({
      review: review || "",
      token: token || "",
      helperOrigin: helperOrigin,
      fetch: fetchImpl,
      isLeaving: function () {
        return unloading;
      }
    });
    var itemEvents = syncParts.createItemEvents(review || "", store);
    var refusals = syncParts.createRefusals({
      review: review || "",
      store: store,
      onFailure: onFailure,
      onItemRefused: onItemRefused
    });
    // The helper stored some events. Told after the outbox is updated, so a
    // reader asking "is anything still queued for this item" gets the answer
    // the helper just gave (choice buttons: a group goes from kept to open).
    var onAcknowledged = typeof opts.onAcknowledged === "function" ? opts.onAcknowledged : function () {};
    // When the armed flush timer fires, and whether it was asked for by
    // something that skips the floor. The timer keeps the EARLIEST deadline it
    // is given (requirement 5): a later request never pushes it back.
    var debounceDue = null;
    var debounceUrgent = false;
    // A flush asked for while a post was in flight. It is remembered, not
    // dropped, and runs the moment that post finishes: a Cmd-Enter pressed
    // during a draft post must not wait for anything (requirement 5).
    var rerun = null;
    var deliveredOnce = false;
    // True from pagehide/beforeunload until this document turns out to stay. A post
    // the browser cancels because the document is going away is NOT the helper
    // being unreachable: the record is already in browser storage and it
    // re-posts on the next load. Calling that abort a failure raised a permanent
    // "the local helper is not reachable" chip on every page after a
    // commit-then-click-a-link, with the helper up the whole time (walkers,
    // 2026-08-14).
    var unloading = false;
    // True from pagehide: this document is gone, not only about to go.
    var gone = false;
    var cursor = 0;
    // R36, reloading a rebuilt page. review/reload/ does all of it.
    var reloader = reloadParts.createPageReloader({
      review: review || "",
      window: win,
      isBusy: isBusy,
      onPageChanged: onPageChanged,
      railState: railState,
      debounceMs: opts.reloadDebounceMs,
      noticeMs: opts.reloadNoticeMs
    });
    // The last agent_liveness the helper sent, and a key over the fields the
    // rail draws from it. The key is kept separately so the change test is one
    // string comparison rather than a deep one on every poll.
    var agentLiveness = null;
    var agentLivenessKey = null;
    var stampCarriable = null;
    // The replies this page has been handed, newest last, for the browser
    // harness to assert on. It drives NO status: a reply having arrived at some
    // point is not evidence about now. Capped so a long review does not grow it
    // without end.
    var repliesSeen = [];
    var REPLIES_KEPT = 50;
    var lock = { checked: false, acquired: null, holder: null, reason: null, unchecked: false };
    var counters = { posts: 0, postsFailed: 0, polls: 0, acknowledged: 0, recordsRead: 0 };

    function requireReview() {
      if (!review) throw new Error("sync: a review id is required; browser storage and the wire are both keyed by it");
      return review;
    }

    // -------------------------------------------------------------------------
    // The status line (R12)
    // -------------------------------------------------------------------------
    //
    // Three states, and the transitions are what a test asserts. STORED means
    // the helper has acknowledged everything this browser holds: while anything
    // is still queued, the honest word is kept-locally, whatever the last
    // request happened to return.
    //
    // THIS LINE SAYS NOTHING ABOUT AGENTS, and that is a fix rather than an
    // omission. It used to promote itself to "Stored · agent reading" as soon as
    // one reply had ever arrived, off a `repliesSeen` list that only ever grew.
    // Nothing aged it out, so the first reply of a session pinned that sentence
    // to the rail for the rest of the session, and it sat directly above a
    // liveness line reading "No agent watching · oldest item 6m" (Ken, live,
    // 2026-08-23). The liveness line is ground truth from files the helper
    // writes; this one is a claim by a page that has no way to know. There is
    // one line about agents on this rail now, and this is not it.

    function setStatus(next) {
      if (next === status) return status;
      status = next;
      onStatus(status);
      return status;
    }

    function recomputeStatus() {
      var pending = pendingCount();
      // Anything the helper refused, could not take, or never answered means
      // the reviewer's typing is living in this browser and nowhere else.
      if (lastFailure || cspRefused) return setStatus(overlay.STATUS.KEPT_LOCALLY);
      if (pending === 0 && (deliveredOnce || helperReachable === true)) {
        // Nothing is queued and the helper is there. Everything durable IS
        // stored, whether this page ever had anything of its own to post.
        return setStatus(overlay.STATUS.STORED);
      }
      // Queued and in flight with nothing wrong: HOLD the current reading
      // rather than flickering between every keystroke and its acknowledgement.
      // Before there is any reading to hold, the true one is that the work is in
      // this browser and the helper has not confirmed it YET. It does not claim
      // an outage: nothing has failed, so saying the helper is away would be an
      // invention (walkers, 2026-08-14).
      if (status === null) return setStatus(overlay.STATUS.KEPT_UNCONFIRMED);
      return status;
    }

    function raise(failure) {
      lastFailure = failure;
      onFailure(failure);
      return failure;
    }

    /**
     * Put up the one connection chip. One at a time: they are rival answers to
     * the same question, so a new one replaces the old. A repeat of the one
     * standing is dropped, since it would only be counting our own retries.
     */
    function raiseConnection(code, detail) {
      var failure = failures.failure(code, detail);
      lastFailure = failure;
      helperReachable = code === "HELPER_UNREACHABLE" ? false : helperReachable;
      if (standing !== code) {
        if (standing) onRecovered(standing);
        standing = code;
        onFailure(failure);
      }
      recomputeStatus();
      return failure;
    }

    /** The gap is over, or no longer worth judging. The chip is not touched. */
    function endGap() {
      if (gap && gap.timer) clearTimeout(gap.timer);
      gap = null;
    }

    /**
     * The helper answered something. Any acknowledged exchange counts: a reply
     * poll, a granted claim, a heartbeat. Every call site is an AUTHENTICATED
     * exchange the helper accepted (the health probe never calls it), so it ends
     * the gap and whichever connection chip is standing.
     *
     * A healthy page polls every second, so with nothing standing this clears
     * nothing: a clear writes browser storage and rebuilds the chip list, which
     * takes other chips' buttons out from under a click.
     */
    function markReachable() {
      var wasSilent = !!(gap && gap.silent);
      endGap();
      lastAcceptedAt = nowMs();
      helperReachable = true;
      // The answer that ends a real gap sends what was typed during it now. The
      // retry on its own could be up to 30 seconds away.
      if (wasSilent) {
        backoffIndex = 0;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
          scheduleFlush(0);
        }
      }
      // A helper that answers polls and takes none of the reviewer's words has
      // not recovered. The chip stays until a post lands.
      if (!postsStuck() && !retired) {
        lastFailure = null;
        if (standing && standing !== "CSP_REFUSED") {
          var ended = standing;
          standing = null;
          onRecovered(ended);
        }
      }
      recomputeStatus();
      return helperReachable;
    }

    // -------------------------------------------------------------------------
    // Minting events
    // -------------------------------------------------------------------------

    // Which event a write is: review/sync/item-events.ts.
    function eventFor(item, options) {
      requireReview();
      return itemEvents.written(item, !!(options && options.existing));
    }

    /**
     * The reviewer deleted their own item, so the helper's projection has to
     * drop it too. Otherwise a comment deleted in the browser stays in
     * review.json and the agent works on something nobody is asking for.
     *
     * ONLY FOR AN ITEM THE HELPER HAS SEEN. A draft deleted before its first
     * flush was never posted, and a delete naming an item the projection has
     * never heard of is a line in the log that means nothing.
     *
     * @param {Object} item the record as it stood before the delete
     */
    function deleteItem(item) {
      return queueNow(item ? itemEvents.deleted : null, item);
    }

    // A delete, a close and a read mark wait for nothing.
    function queueNow(make, item) {
      if (readOnly || !item) return null;
      requireReview();
      var event = make(item);
      if (!event) return null;
      store.queueEvent(requireReview(), event);
      scheduleFlush(0);
      recomputeStatus();
      return event;
    }

    /**
     * MARK AS DONE: the reviewer closed this item themselves.
     *
     * An explicit act at one revision, posted as item.closed with the item id
     * and that revision and nothing else. It carries no record, because the
     * helper never takes a state the browser claims: the projection applies
     * the close only when the item is still outstanding at exactly this
     * revision, and refuses a stale one the way it refuses a stale reply.
     *
     * Only for an item the helper has heard of, as with a delete: a ready
     * event still in the outbox counts, and goes first.
     *
     * @param {Object} item the record as the close leaves it (lifecycle.closeItem)
     */
    function closeItem(item) {
      return queueNow(item ? itemEvents.closed : null, item);
    }

    /**
     * The reviewer read an agent's reply: its card was opened.
     *
     * Posted as reply.seen with the item id and the reply's stamp
     * (record.replyStamp) and nothing else, the way a close is posted: no
     * record, because the helper never takes a mark the browser claims. The
     * projection records it only when it names the item's current reply. The
     * Done tab calls this once per stamp, when it writes its own mark; another
     * browser adopts it from the reply poll.
     *
     * @param {Object} item the record whose current reply was read
     */
    function markReplySeen(item) {
      return queueNow(item ? itemEvents.replySeen : null, item);
    }

    /**
     * The typing path. SYNCHRONOUS and non-blocking: the event is queued in
     * browser storage in this task, and the network happens later or never.
     *
     * @param {Object} item the record as stored
     * @param {{immediate?: string, existing?: boolean, withdrawnFromReady?: boolean}} [options]
     *   `immediate` is one of protocol.FLUSH.IMMEDIATE_ON; `existing` says this
     *   record already exists and only its content changed (see item-events.ts);
     *   `withdrawnFromReady` says this write is the keystroke that just took the
     *   item off ready and back to draft.
     */
    function recordItem(item, options) {
      // A refused window is READ-ONLY (finding 1): it writes nothing to the
      // shared bucket, so it cannot clobber the holder's work last-keystroke-
      // wins. Boot also tears down the edit/comment handlers, so in practice
      // nothing calls this; the guard is the belt to that suspenders.
      if (readOnly) return null;
      var opts2 = options || {};
      runDraftItems[item[record.FIELD.ID]] = record.isRunRecord(item);
      if (record.isChoice(item)) choiceItems[item[record.FIELD.ID]] = true;
      // A press starts or extends the hold. A follow-up typed on a choice card
      // is not a press: it waits only for a hold already running.
      if (opts2.press === true) notePress();
      var event = eventFor(item, opts2);
      store.queueEvent(requireReview(), event);
      if (opts2.immediate) {
        if (protocol.FLUSH.IMMEDIATE_ON.indexOf(opts2.immediate) === -1) {
          throw new Error(
            "sync.recordItem: immediate must be one of " + protocol.FLUSH.IMMEDIATE_ON.join(", ") + ", got " + opts2.immediate
          );
        }
        // A commit goes at once without taking every other item's drafts with
        // it: the ready item is not draft-only, so flush sends it whole, and
        // the rest keep their floor. Leaving (blur, hide, navigation, unload)
        // is the risky moment, so there everything goes.
        scheduleFlush(0, { urgent: opts2.immediate !== "ready" });
      } else if (record.isDraft(item)) {
        var id = item[record.FIELD.ID];
        if (opts2.withdrawnFromReady) {
          // THE FIRST KEYSTROKE THAT TAKES AN ITEM OFF READY IS NOT AN
          // ORDINARY DRAFT EDIT. Without this, it fell into the branch below
          // and waited on whatever floor an earlier draft (from before the
          // item was ever marked ready) had left standing, up to 10 seconds
          // during which the agent still read the old, ready wording as
          // current (review finding, spec 20260922.01). This write goes on
          // the ordinary debounce instead, exactly like ready/created/deleted
          // events. The floor this item's OWN drafts then reset, so keystroke
          // two onward still waits its turn, the way requirement 4 asks.
          delete draftSentAt[id];
          scheduleFlush(protocol.FLUSH.HELPER_DEBOUNCE_MS);
        } else {
          // A draft waits for its item's floor, and at least the debounce, so
          // the first few keystrokes of a new comment go as one post.
          var wait = draftDueAt(id) - nowMs();
          scheduleFlush(Math.max(protocol.FLUSH.HELPER_DEBOUNCE_MS, wait));
        }
      } else {
        scheduleFlush(protocol.FLUSH.HELPER_DEBOUNCE_MS);
      }
      recomputeStatus();
      return event;
    }

    // PRESSES TRAVEL TOGETHER (choice buttons, docs/features/
    // 20261013.01_choice_buttons). A press is recorded with no immediate
    // flush, and every queued event of a choice item waits in splitForFloor
    // until PRESS_QUIET_MS after the page's last press, or PRESS_CAP_MS after
    // the first press still held, whichever comes first. `firstAt` is null
    // whenever nothing is held: a post that carries the choice events ends the
    // hold, so a press made during that post starts a new one, and a post that
    // fails retries on the ordinary backoff rather than waiting again.
    var pressHold = { firstAt: null, lastAt: null };
    var choiceItems = Object.create(null);

    function notePress() {
      var now = nowMs();
      pressHold.lastAt = now;
      if (pressHold.firstAt === null) pressHold.firstAt = now;
    }

    function pressDueAt() {
      if (pressHold.firstAt === null) return 0;
      return Math.min(pressHold.lastAt + protocol.FLUSH.PRESS_QUIET_MS, pressHold.firstAt + protocol.FLUSH.PRESS_CAP_MS);
    }

    function isChoiceEvent(event) {
      var id = event && event[protocol.EVENT_FIELD.ITEM];
      if (id && choiceItems[id]) return true;
      var carried = event && event.record;
      return !!carried && carried[record.FIELD.KIND] === record.KIND.CHOICE;
    }

    // When an item's drafts may next go to the helper: the floor after its last
    // draft post, or now when this page has never posted it.
    function draftDueAt(itemId) {
      var at = draftSentAt[itemId];
      var floor = runDraftItems[itemId] ? protocol.FLUSH.RUN_DRAFT_FLOOR_MS : protocol.FLUSH.DRAFT_FLOOR_MS;
      return typeof at === "number" ? at + floor : 0;
    }

    /**
     * Split the queue into what goes now and what waits for the floor.
     *
     * AN ITEM WAITS ONLY WHEN EVERY EVENT IT HAS QUEUED IS A DRAFT, and it
     * waits whole. An item with a ready (or a delete) queued goes whole, its
     * older draft included and in queue order, so a ready never reaches the
     * helper ahead of the draft it replaced. Events keep their queue order
     * either way; this only drops some.
     *
     * @returns {{send: Object[], waitUntil: number|null, draftsOnly: Object}}
     *   `draftsOnly` is item id -> true when everything queued for it is a draft
     */
    function splitForFloor(events, now) {
      var draftsOnly = Object.create(null);
      events.forEach(function (event) {
        var id = event[protocol.EVENT_FIELD.ITEM];
        if (!id) return;
        var isDraftEvent = event.draft === true;
        draftsOnly[id] = (draftsOnly[id] === undefined ? true : draftsOnly[id]) && isDraftEvent;
      });
      var waitUntil = null;
      var waiting = Object.create(null);
      Object.keys(draftsOnly).forEach(function (id) {
        if (!draftsOnly[id]) return;
        var due = draftDueAt(id);
        if (due > now) {
          waiting[id] = true;
          if (waitUntil === null || due < waitUntil) waitUntil = due;
        }
      });
      // A choice item waits whole for the press hold, whatever it has queued.
      var pressDue = pressDueAt();
      if (pressDue > now) {
        events.forEach(function (event) {
          var id = event[protocol.EVENT_FIELD.ITEM];
          if (!id || waiting[id] || !isChoiceEvent(event)) return;
          waiting[id] = true;
          if (waitUntil === null || pressDue < waitUntil) waitUntil = pressDue;
        });
      }
      return {
        send: events.filter(function (event) {
          return !waiting[event[protocol.EVENT_FIELD.ITEM]];
        }),
        waitUntil: waitUntil,
        draftsOnly: draftsOnly
      };
    }

    // -------------------------------------------------------------------------
    // Posting
    // -------------------------------------------------------------------------

    /**
     * Drain the outbox. Never throws, never blocks a caller who does not await
     * it, and idempotent: the helper acknowledges by event_id, so a re-post
     * after a timeout cannot double-count.
     */
    function flush(flushOptions) {
      var fo = flushOptions || {};
      // The page is going and will not be here to follow up, so what the post
      // in flight does not carry goes now, beside it.
      if (flushing && !fo.unload) {
        // Remembered, not dropped. See `rerun`.
        rerun = {
          urgent: !!(fo.urgent || (rerun && rerun.urgent)),
          force: !!(fo.force || (rerun && rerun.force))
        };
        return Promise.resolve({ sent: 0, remaining: pendingCount(), busy: true });
      }
      if (cspRefused || retired) return Promise.resolve({ sent: 0, remaining: pendingCount(), refused: true });
      // HOLD (docs/features/20260917.01_hold_toggle): a gate on this call, not
      // a new state and not a new wire event. The event already sits queued in
      // the outbox exactly as it would with the helper unreachable; this is the
      // one place that decides whether to actually post it. `force` is how the
      // two callers who must get past the gate ask for that: drainOutbox, so
      // ending a review with items held still flushes them first (R6), and
      // releasing Hold itself, which flushes immediately, in one pass (R3).
      // A READ MARK IS NOT HELD. reply.seen is not work for an agent and wakes
      // nothing; holding it back only keeps the menu bar counting a reply the
      // reviewer has read. So a held flush posts the read marks and leaves
      // everything else where it is.
      var held = !fo.force && typeof store.isHeld === "function" && store.isHeld(requireReview());
      // ONCE THE DOCUMENT IS LEAVING, EVERY FLUSH IS AN UNLOAD FLUSH.
      //
      // The cap and the keepalive header belong to the MOMENT, not to the
      // caller. The unload flush had them and an ordinary flush did not, so a
      // body the unload path refused for being oversize went out anyway
      // whenever an ordinary flush happened to run in the same window. That is
      // not hypothetical. Committing on navigation queues its event on the
      // ordinary 750ms debounce (deliberately: asking for an immediate flush
      // there would be the same mistake), and a document stays alive from
      // beforeunload until the browser has fetched the next page. Slower than
      // the debounce and the timer fired, and editing_navigation's "a body past
      // the keepalive cap does not go out at unload" found a 70KB edit on the
      // helper's disk, twice on CI in one day.
      //
      // Refusing the ordinary flush outright was the first fix and it was too
      // blunt: it took away the one delivery a small edit committed by a link
      // click had left, on a page whose next address carries no credential to
      // re-post from. So the flush still runs; it just runs under the unload
      // path's rules.
      var leaving = !!fo.unload || unloading;

      var queued = store.pendingEvents(requireReview()).filter(function (event) {
        return !sending[event.event_id];
      });
      if (flushing && !queued.length) return Promise.resolve({ sent: 0, remaining: pendingCount(), busy: true });
      if (held) {
        queued = queued.filter(function (event) {
          return event[protocol.EVENT_FIELD.EVENT] === protocol.EVENT.REPLY_SEEN;
        });
        if (!queued.length) return Promise.resolve({ sent: 0, remaining: pendingCount(), held: true });
      }
      if (!queued.length) {
        recomputeStatus();
        return Promise.resolve({ sent: 0, remaining: 0 });
      }

      // THE DRAFT FLOOR, here and nowhere else, so every sender (the typing
      // timer, the poll loop, the follow-up after a post) goes through it.
      // Leaving the box, hiding the tab, leaving the page, releasing Hold and
      // ending the review all skip it.
      var now = nowMs();
      var split = splitForFloor(queued, now);
      var events = fo.urgent || fo.force || leaving ? queued : split.send;
      if (!events.length) {
        scheduleFlush(Math.max(0, split.waitUntil - now));
        recomputeStatus();
        return Promise.resolve({ sent: 0, remaining: queued.length, waiting: true });
      }

      var body = JSON.stringify({ review: requireReview(), events: events });

      // The unload path. Keepalive carries the headers D11 requires, which
      // sendBeacon cannot; oversize is a delay, never a loss, because the
      // events are already in browser storage.
      if (leaving && !protocol.fitsKeepalive(body)) {
        return Promise.resolve({ sent: 0, remaining: events.length, oversize: true });
      }

      flushing = true;
      events.forEach(function (event) {
        sending[event.event_id] = true;
      });
      state = STATE.IN_FLIGHT;
      counters.posts += 1;
      // The held presses are going out, so the hold ends here. A press made
      // while this post is in flight starts a fresh one.
      if (events.some(isChoiceEvent)) pressHold.firstAt = null;

      // Start each draft-only item's floor now, when its post goes out, so a
      // keystroke that lands during the post waits its turn. Kept to put back
      // if the post fails: a draft that never arrived should not also wait.
      var floorBefore = Object.create(null);
      events.forEach(function (event) {
        var id = event[protocol.EVENT_FIELD.ITEM];
        if (!id || !split.draftsOnly[id] || id in floorBefore) return;
        floorBefore[id] = draftSentAt[id];
        draftSentAt[id] = now;
      });

      // Keepalive on any flush leaving with the document, not only the one the
      // unload path asked for: an ordinary fetch started here dies with the
      // page otherwise.
      var ask = { body: body, keepalive: leaving, onStillWaiting: noteStillWaiting, personWaits: false };

      var firstUntaken = postFailingSince === null;
      if (firstUntaken) postFailingSince = now;
      if (postSilentSince === null) postSilentSince = now;
      var posted = requests.send("events.append", ask).then(function (result) {
        flushing = false;
        events.forEach(function (event) {
          delete sending[event.event_id];
        });
        var answered = result.kind === "ok" ? syncParts.parsePostAnswer(result.body) : null;
        // An answer that names none of the events stored nothing. Taken as a
        // success it was posted again at once, hundreds of times a second,
        // while the page said the work was stored.
        if (answered && !syncParts.namesAny(events, answered)) {
          answered = null;
          result = { kind: "refused", status: result.status, body: { error: { message: "the answer names none of the events sent" } } };
        }
        if (answered) {
          var accepted = answered.accepted;
          var refusedIds = refusals.settle(events, answered);
          // BOTH OF THESE ARE WRITES INTO BROWSER STORAGE, inside a promise
          // chain with no catch of its own. A full storage throwing here is an
          // unhandled rejection raised after `flushing` has already gone back to
          // false, which leaves the reviewer with a client that looks idle and a
          // console error nobody sees. Guarded, it is a chip on the rail and the
          // events simply stay queued for the next flush.
          failures.tolerateStorageQuota(function () {
            store.acknowledge(requireReview(), accepted.concat(refusedIds));
          }, onFailure);
          // Finding 10: beside dropping the accepted events from the outbox,
          // stamp the items acknowledged when the helper named the event
          // carrying its current rev, so merge.js can let the store win at
          // equal rev. One write for the whole answer.
          if (accepted.length) {
            var acceptedIds = new Set(accepted);
            var marks = [];
            events.forEach(function (ev) {
              if (!acceptedIds.has(ev.event_id)) return;
              var itemId = ev[protocol.EVENT_FIELD.ITEM];
              var rev = ev[protocol.EVENT_FIELD.REV];
              if (itemId && typeof rev === "number") marks.push({ id: itemId, rev: rev });
            });
            failures.tolerateStorageQuota(function () {
              store.markAcknowledged(requireReview(), marks);
            }, onFailure);
          }
          deliveredOnce = true;
          counters.acknowledged += accepted.length;
          postFailingSince = null;
          lastPostRefused = false;
          postSilentSince = null;
          markReachable();
          backoffIndex = 0;
          state = STATE.IDLE;
          recomputeStatus();
          if (accepted.length) {
            try {
              onAcknowledged(accepted.length);
            } catch (err) {
              // A listener's trouble is never the post's.
            }
          }
          var remaining = pendingCount();
          // What arrived during the post goes through flush again at once, and
          // flush decides: drafts typed meanwhile wait for their floor, and a
          // commit or a leaving moment asked for meanwhile goes now. This used
          // to post everything at once, which is why a typing page reached the
          // helper about once a second (DRAFT_PERSISTENCE.md section 4).
          var again = rerun;
          rerun = null;
          // A held review's other events stay queued on purpose: posting its
          // read marks is not a reason to come straight back for them.
          if (((remaining > 0 && !held) || again) && !leaving) scheduleFlush(0, again);
          return { sent: accepted.length, remaining: remaining };
        }

        // Nothing arrived. The floor goes back to where it was, and a flush
        // remembered during this post is covered by the retry below, which
        // posts everything queued.
        restoreFloor(floorBefore);
        rerun = null;

        // The document went away mid-request. Nothing failed and nothing is
        // lost, so nothing is said: the events are in browser storage and the
        // next load posts them.
        if (abortedByTeardown(result)) {
          if (firstUntaken) postFailingSince = null;
          postSilentSince = null;
          state = STATE.IDLE;
          recomputeStatus();
          return { sent: 0, remaining: pendingCount(), aborted: true };
        }

        counters.postsFailed += 1;
        state = STATE.RETRYING;
        lastPostRefused = result.kind === "refused";
        if (lastPostRefused) postSilentSince = null;
        noteFailedRequest(result, now, "post");
        recomputeStatus();
        if (!leaving && !retired) scheduleRetry();
        return {
          sent: 0,
          remaining: pendingCount(),
          failed: true,
          timedOut: result.kind === "timed_out",
          waitedMs: result.kind === "timed_out" ? result.waitedMs : null
        };
      });
      flushInFlight = posted;
      return posted;
    }

    function restoreFloor(before) {
      Object.keys(before).forEach(function (id) {
        if (typeof before[id] === "number") draftSentAt[id] = before[id];
        else delete draftSentAt[id];
      });
    }

    /**
     * Send what is queued now, past the draft floor, because the reviewer is
     * leaving: the box (`blur`), the tab (`hide`). Hold still applies, so a held
     * review posts nothing here. A post already in flight is not interrupted;
     * this is remembered and runs the moment it finishes.
     *
     * @param {string} reason one of protocol.FLUSH.IMMEDIATE_ON
     */
    function flushNow(reason) {
      if (protocol.FLUSH.IMMEDIATE_ON.indexOf(reason) === -1) {
        throw new Error("sync.flushNow: reason must be one of " + protocol.FLUSH.IMMEDIATE_ON.join(", ") + ", got " + reason);
      }
      if (readOnly || !store) return Promise.resolve({ sent: 0, remaining: 0 });
      if (retryTimer) return Promise.resolve({ sent: 0, remaining: pendingCount(), retrying: true });
      if (pendingCount() === 0 && !flushing) return Promise.resolve({ sent: 0, remaining: 0 });
      return flush({ urgent: true });
    }

    /**
     * Drain the outbox to EMPTY, and only then answer.
     *
     * `flush` is the typing path's version: it returns `busy` rather than
     * queueing behind a post that is already going out, because nobody typing
     * needs to wait. End review does need to wait. The reviewer's last
     * keystrokes are still sitting behind the 750ms debounce when they reach
     * for the door, and archiving the review out from under them loses the last
     * thing they wrote (protocol.FLUSH names blur and navigation as immediate
     * for the same reason).
     *
     * A post that fails stops the loop: the helper is not answering, so the end
     * post is about to fail too and the caller reports that instead of spinning.
     */
    function drainOutbox(attempts) {
      var left = typeof attempts === "number" ? attempts : DRAIN_ATTEMPTS;
      // The debounce is about to be redundant, and a timer that fires mid-drain
      // is one more post racing the archive.
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      var settled = flushing && flushInFlight ? flushInFlight : Promise.resolve(null);
      return settled
        .then(function (last) {
          // The post already out waited its whole limit for nothing. Another
          // would only keep the person who is ending the review waiting again.
          if (last && last.timedOut) return last;
          // force: true, because ending a review force-flushes anything still
          // held (R6). Ending a review discards nothing, held or not.
          return flush({ force: true });
        })
        .then(function (result) {
          var r = result || {};
          if (!r.remaining || r.failed || r.refused || r.aborted) return r;
          if (left <= 1) return r;
          return drainOutbox(left - 1);
        });
    }

    /**
     * True when this request died because the page is being torn down, rather
     * than because anything is wrong with the helper. An answer that arrives
     * while the document is unloading says nothing either. A timeout IS a real
     * failure.
     */
    function abortedByTeardown(result) {
      if (result.kind === "left") return true;
      return unloading && result.kind !== "ok" && result.kind !== "timed_out";
    }

    // How many events are waiting. Asked on every poll tick, from here and from
    // recomputeStatus, so it asks the store for its COUNT rather than for the
    // queue: the old spelling parsed the whole outbox out of browser storage
    // once a second per caller (the 2026-09-16 memory audit, finding 1).
    function pendingCount() {
      if (!store) return 0;
      if (typeof store.pendingCount === "function") return store.pendingCount(requireReview());
      return store.pendingEvents(requireReview()).length;
    }

    /**
     * Arm the flush timer.
     *
     * IT KEEPS THE EARLIEST DEADLINE IT HAS BEEN GIVEN. A later request never
     * pushes an armed timer back, so continuous typing cannot starve a post,
     * and a request that skips the draft floor (`urgent`) is carried to the
     * flush the timer runs, whichever request set the time.
     *
     * @param {number} delayMs
     * @param {{urgent?: boolean, force?: boolean}} [options]
     */
    function scheduleFlush(delayMs, options) {
      var o = options || {};
      var due = nowMs() + delayMs;
      var urgent = !!(o.urgent || o.force);
      if (debounceTimer && debounceDue !== null && debounceDue <= due) {
        if (urgent) debounceUrgent = true;
        return;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceUrgent = urgent || (debounceTimer ? debounceUrgent : false);
      debounceDue = due;
      // harness-allow-timer: protocol.FLUSH's post to the helper, at the
      // debounce or the draft floor. The ONLY wait in the design is on the post
      // to the helper, never on the write to browser storage.
      debounceTimer = setTimeout(function () {
        var runUrgent = debounceUrgent;
        debounceTimer = null;
        debounceDue = null;
        debounceUrgent = false;
        flush(runUrgent ? { urgent: true } : undefined);
      }, delayMs);
    }

    function scheduleRetry() {
      if (retryTimer) return;
      var wait = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)];
      backoffIndex += 1;
      // harness-allow-timer: the capped retry backoff. It never gives up, which
      // is the promise that a stopped helper costs the reviewer nothing.
      retryTimer = setTimeout(function () {
        retryTimer = null;
        flush();
      }, wait);
    }

    // -------------------------------------------------------------------------
    // The reply poll loop (3A reads this; it never edits this file)
    // -------------------------------------------------------------------------
    //
    // The cursor is a seq from the log, never a
    // timestamp: two events in one millisecond are ordinary and a clock that
    // steps backwards silently skips work.

    /**
     * V31: the records the helper holds for this page, whole, so the boot can
     * take in comments made at this page's old address. One GET, behind the
     * same token and Origin checks as every review route.
     *
     * RESOLVES ONLY WITH A GOOD ANSWER. An empty list in place of a failure
     * read as "the helper holds nothing", and the page stayed without comments
     * it should have shown. A read that fails is owed, and the poll chain asks
     * again (askOwedRecords).
     *
     * @returns {Promise<{records: Object[], others: Object[]}>}
     */
    var owedRecords = null;
    function readRecords() {
      if (owedRecords) return owedRecords.promise;
      var pagePath = pagePathNow();
      if (!pagePath) return Promise.resolve({ records: [], others: [] });
      var owed = { promise: null, resolve: null, pagePath: pagePath, asking: false, tries: 0, dueAt: 0 };
      owed.promise = new Promise(function (resolve) {
        owed.resolve = resolve;
      });
      owedRecords = owed;
      askOwedRecords();
      return owed.promise;
    }

    /**
     * Ask for the records still owed, when they are due. After the first try
     * this runs only behind a poll the helper just answered, so it adds nothing
     * to a helper that is away and nothing to a page nobody is looking at.
     */
    function askOwedRecords() {
      var owed = owedRecords;
      if (!owed || owed.asking || nowMs() < owed.dueAt) return;
      owed.asking = true;
      requests.send("records.read", { query: { review: requireReview(), page_path: owed.pagePath } }).then(
        function (result) {
          owed.asking = false;
          var body = result.kind === "ok" ? result.body : null;
          if (!body || !Array.isArray(body.records)) {
            owed.dueAt = nowMs() + BACKOFF_MS[Math.min(owed.tries, BACKOFF_MS.length - 1)];
            owed.tries += 1;
            return;
          }
          owedRecords = null;
          counters.recordsRead += 1;
          owed.resolve({ records: body.records, others: Array.isArray(body.others) ? body.others : [] });
        }
      );
    }

    function pagePathNow() {
      return win && win.location && typeof win.location.pathname === "string"
        ? win.location.pathname
        : doc && doc.location && typeof doc.location.pathname === "string"
          ? doc.location.pathname
          : null;
    }

    function poll() {
      counters.polls += 1;
      var askedAt = nowMs();
      var query = { review: requireReview(), since: cursor };
      var pagePath = pagePathNow();
      if (pagePath) query.page_path = pagePath;
      return requests.send("replies.poll", { query: query, onStillWaiting: noteStillWaiting }).then(
        function (result) {
          if (result.kind !== "ok") {
            // A poll the navigation cancelled says nothing about the helper.
            if (abortedByTeardown(result)) return { events: [] };
            // Returned rather than fired and forgotten, so one awaited poll is
            // one settled reading and a test can assert the chips.
            return noteFailedRequest(result, askedAt, "poll").then(function () {
              recomputeStatus();
              return { events: [] };
            });
          }
          // The helper answered. That is proof it is there, and it is the ONLY
          // proof a page with an empty outbox can have: it never posts.
          markReachable();
          askOwedRecords();
          var events = (result.body && result.body.events) || [];
          // ONLY A POLL MOVES THE CURSOR. A post's answer names the last event in
          // the log too, and taking it skipped every answer that came while this
          // page was closed whenever a post was answered before the first poll.
          if (typeof (result.body && result.body.seq) === "number") cursor = result.body.seq;
          reloader.noteTargetMtime(result.body && result.body.target_mtime);
          noteStampCarriable(result.body && result.body.stamp_carriable);
          noteAgentLiveness(result.body && result.body.agent_liveness);
          if (events.length) {
            repliesSeen = repliesSeen.concat(events).slice(-REPLIES_KEPT);
            onReplies(events);
          }
          recomputeStatus();
          return { events: events, seq: cursor };
        }
      );
    }

    /**
     * The helper's report on whether an agent is listening.
     *
     * Raised when the payload MATERIALLY CHANGES, not only when the state string
     * does. Raising on the state alone froze the one line that carries a number:
     * "No agent watching, oldest item 1m" stayed at 1m for as long as nothing
     * else changed, because the state was still unattended and the rail was
     * never told again. Every field the line is drawn from is in the key.
     *
     * It is still not "every poll": an unchanged payload raises nothing, so a
     * quiet rail is not repainted once a second. The rail runs its own slow tick
     * for the age between deliveries.
     *
     * @param {object|null} value the agent_liveness object, or null
     * @returns {boolean} true when something changed and the callback fired
     */
    function noteAgentLiveness(value) {
      if (!value || typeof value !== "object") return false;
      agentLiveness = value;
      var next = livenessKey(value);
      if (next === agentLivenessKey) return false;
      agentLivenessKey = next;
      onAgentLiveness(value);
      return true;
    }

    // Every field the rail's agent line is drawn from, in one string. A deep
    // compare would be the same answer for more code; the object is five scalars
    // wide and that is the whole of it.
    function livenessKey(value) {
      var f = protocol.AGENT_LIVENESS.FIELD;
      return [
        value[f.STATE],
        // Whether anything holds the feed: its first answer is often "cannot
        // tell", and the rail has to hear when it becomes yes or no.
        value[f.LISTENING],
        value[f.MONITOR_AT],
        value[f.ACTIVITY_AT],
        value[f.UNANSWERED],
        value[f.OLDEST_UNANSWERED_AT],
        value[f.OLDEST_ITEM],
        value[f.SESSION_ID],
        value[f.STATE_DIR_FLAG],
        value[f.NAME]
      ].join("|");
    }

    /**
     * Can the SOURCE behind this page hold a data-lahe-id? The helper's answer.
     *
     * Only the helper knows the source: a Markdown review renders to HTML, so
     * the page in the browser is .html while the file an agent edits is .md,
     * with nowhere to put an attribute. Null or missing leaves it unknown, and
     * an unknown falls back to what the record itself can say (replay's
     * stampMissingFromPage). An old helper that never sends the field therefore
     * behaves exactly as it did.
     */
    function noteStampCarriable(value) {
      if (typeof value !== "boolean") return false;
      var first = stampCarriable === null;
      stampCarriable = value;
      // The first answer is what the page check was waiting for (see replay's
      // stampMissingFromPage): it declines while the answer is unknown, so
      // boot tells it to run once the answer is in hand.
      if (first) onStampCarriable(value);
      return true;
    }

    // -------------------------------------------------------------------------
    // The poll chain (spec 20260928.01, quiet tab polling)
    // -------------------------------------------------------------------------
    //
    // A CHAIN, NOT A CLOCK. Each poll schedules the next one when it has
    // answered, at the pace for the page's attention, so a hidden page can
    // simply not schedule one, and only one poll is ever in flight.

    function schedulePoll() {
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      // Hidden polls nothing. Becoming visible restarts the chain.
      if (!started || attention === ATTENTION.HIDDEN) return null;
      var wait = attention === ATTENTION.VISIBLE ? VISIBLE_POLL_INTERVAL_MS : POLL_INTERVAL_MS;
      // harness-allow-timer: the reply poll chain, once a second focused and
      // every 30 seconds visible (both pinned at the top of this file).
      pollTimer = setTimeout(runPoll, wait);
      return pollTimer;
    }

    function runPoll() {
      pollTimer = null;
      if (pollInFlight) return null;
      pollInFlight = true;
      lastPollAt = nowMs();
      var after = function () {
        pollInFlight = false;
        if (pendingCount() > 0 && !retryTimer && !flushing) flush();
        if (started && !pollTimer) schedulePoll();
      };
      return poll().then(after, after);
    }

    function startPolling() {
      if (pollTimer || pollInFlight) return pollTimer;
      return schedulePoll();
    }

    /**
     * Poll right now, because the reviewer just came back. Once: a return fires
     * both focus and visibilitychange, and a poll already in flight or started
     * in the last second answers for both.
     */
    function pollNow() {
      if (!started || pollInFlight || attention === ATTENTION.HIDDEN) return null;
      if (lastPollAt && nowMs() - lastPollAt < POLL_INTERVAL_MS) return null;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      return runPoll();
    }

    /**
     * The page's attention changed (review/sync/attention.ts tells each change
     * once, and sends the drafts first when the tab is hidden).
     *
     *  - Going hidden stops the reply poll. Losing focus in any way stops
     *    the read-only re-ask. The heartbeat is left alone here: its next
     *    beat, at most 10 seconds out, tells the helper this tab is quiet, and
     *    only once the helper has granted that does it slow.
     *  - Gaining focus, or becoming visible from hidden, polls at once. That
     *    one poll brings any reply that arrived meanwhile and any reload a
     *    rebuild owes. Then the chain runs at the new pace.
     *  - Losing focus while still visible only moves the next poll to the
     *    30 second pace.
     *  - Gaining focus, when the helper was told quiet, beats at once to say
     *    otherwise, which is also the check that this window still holds it.
     *    Visible and hidden are both quiet, so moving between them beats
     *    nothing.
     */
    function onAttention(next, was) {
      attention = next;
      if (next === ATTENTION.HIDDEN) {
        goHidden();
        return;
      }
      var wake = next === ATTENTION.FOCUSED || was === ATTENTION.HIDDEN;
      // A request still waiting from before gets its ten seconds from now.
      if (was === ATTENTION.HIDDEN && requests.oldestWaiting() !== null) openGap(nowMs());
      if (wake) pollNow();
      if (!pollInFlight) schedulePoll();
      if (next === ATTENTION.FOCUSED && heartbeatTimer && toldQuiet) {
        clearTimeout(heartbeatTimer);
        heartbeatTimer = null;
        postHeartbeat();
        scheduleHeartbeat();
      }
      if (readOnly) {
        // Asked at once on gaining focus, because it has not asked since it
        // lost it. Without focus, scheduleLiveness arms nothing.
        if (next === ATTENTION.FOCUSED) pollLiveness();
        scheduleLiveness();
      }
    }

    function goHidden() {
      // Nobody is looking and the polls stop, so there is nothing to judge a
      // gap by. The page asks afresh when it is shown again.
      if (!standing) endGap();
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      if (livenessTimer) clearTimeout(livenessTimer);
      livenessTimer = null;
    }

    var watch = syncParts.createAttentionWatch({
      document: doc && typeof doc.addEventListener === "function" ? doc : null,
      window: win && typeof win.addEventListener === "function" ? win : null,
      onHide: function () {
        flushNow("hide");
      },
      // A person at a page that said it may leave shows that it stayed.
      onPersonActed: function () {
        if (unloading && !gone) staysOpen();
      },
      onChange: onAttention
    });

    // -------------------------------------------------------------------------
    // What a failed request means
    // -------------------------------------------------------------------------
    //
    // A failed fetch says almost nothing. A helper that is restarting, one that
    // is busy, and one that refuses this page's address or token all reach the
    // page as the same network error: every route carries the custom header D11
    // requires, so the browser preflights, and it hides a refused preflight and
    // a refusal with no CORS header alike.
    //
    // A status the page CAN read is an answer (noteErrorStatus): it never opens
    // a gap. Posts answered so for OUTAGE_GRACE_MS get their own chip, a 410
    // means the review was retired, and 401 and 403 name what they refuse.
    //
    // Any other failure opens a GAP and the page asks `health`, which needs no token
    // and no preflight, and which says whether it knows this page's address for
    // this review (address_known). What goes on screen, and when:
    //
    //   the helper says it does not know the address, for ADDRESS_CONFIRM_MS
    //       the address chip
    //   nothing accepted for OUTAGE_GRACE_MS, and the helper is silent, or
    //   requests go unanswered
    //       the "isn't answering" chip
    //   nothing accepted for OUTAGE_GRACE_MS, and the helper is up and turning
    //   requests away at once
    //       the refused-page chip (the token)
    //
    // Until then nothing changes on screen, the status line and its dot
    // included. No answer is never read as a refusal.
    //
    // A slow helper opens no gap: its answers come. A request still waiting at
    // OUTAGE_GRACE_MS does (noteStillWaiting), and it goes on waiting, so the
    // answer that ends the outage is used like any other.

    function pageHref() {
      var where = (win && win.location) || (doc && doc.location) || null;
      return where && where.href ? String(where.href) : "this page";
    }

    function pageOrigin() {
      var where = (win && win.location) || (doc && doc.location) || null;
      return where && where.origin ? String(where.origin) : "this page's origin";
    }

    // What a chip keeps behind Details: review/sync/connection-words.ts.
    function connectionDetail(code, said) {
      return syncParts.connectionDetail(
        code,
        { review: review || "(unknown)", href: pageHref(), origin: pageOrigin(), helperOrigin: helperOrigin },
        said || null
      );
    }

    /** Has posting failed for long enough that the reviewer should know? */
    function postsStuck() {
      if (postFailingSince === null || nowMs() - postFailingSince < OUTAGE_GRACE_MS) return false;
      if (readOnly || pendingCount() === 0) return false;
      // Held work is not being posted at all, so nothing is failing.
      return !(store && typeof store.isHeld === "function" && store.isHeld(requireReview()));
    }

    // What health is taken to say when a question has gone unanswered.
    var NO_ANSWER = { answered: false, addressKnown: null };

    function armGapTimer(at) {
      if (gap.timer) clearTimeout(gap.timer);
      // harness-allow-timer: the end of the outage grace.
      gap.timer = setTimeout(checkGap, Math.max(0, at - nowMs()));
    }

    /**
     * The grace has run out with nothing accepted. Say so if a question has
     * gone unanswered; a page with none out (one nobody is looking at polls
     * every 30 seconds) asks first instead of judging a gap by one missed poll.
     */
    function checkGap() {
      if (!gap || cspRefused || retired || standing === "HELPER_UNREACHABLE") return;
      gap.timer = null;
      var now = nowMs();
      var oldest = requests.oldestWaiting();
      var due = Math.max(gap.since + OUTAGE_GRACE_MS, oldest === null ? 0 : oldest + SLOW_ANSWER_MS);
      if (now < due) {
        armGapTimer(due);
        return;
      }
      if (oldest !== null) {
        noAnswerSince(oldest);
        return;
      }
      requests.askHealth().then(function (health) {
        if (!gap || cspRefused) return;
        if (gap.timer) clearTimeout(gap.timer);
        gap.timer = null;
        // Up again, or up all along: let a real request say which.
        if (health.answered && health.addressKnown !== false) pollNow();
        else judgeGap(health);
      });
      armGapTimer(now + SLOW_ANSWER_MS);
    }

    function noAnswerSince(askedAt) {
      gap.last = { kind: "timed_out", waitedMs: Math.round((nowMs() - askedAt) / 1000) * 1000 };
      judgeGap(NO_ANSWER);
    }

    function openGap(askedAt) {
      if (gap) return;
      // From when the request was sent, or from the last thing accepted since.
      gap = { since: Math.max(askedAt, lastAcceptedAt), timer: null, last: { kind: "timed_out", waitedMs: REQUEST_TIMEOUT_MS }, wasUp: false, silent: false, unknownSince: null };
      armGapTimer(gap.since + OUTAGE_GRACE_MS);
    }

    /** A poll or a post has gone OUTAGE_GRACE_MS without an answer. */
    function noteStillWaiting(askedAt) {
      if (cspRefused || retired || unloading || attention === ATTENTION.HIDDEN) return;
      openGap(askedAt);
      // Polls may be answered all this time while a post is not.
      if (postsStuck()) noAnswerSince(askedAt);
      else checkGap();
    }

    /**
     * A request failed. A status the page can read is an answer and is told
     * apart first. Otherwise open the gap if this is the first, and see whether
     * it has gone on long enough, or is clear enough, to say something.
     *
     * @param {object} result the answer requests.send gave
     * @param {number} askedAt when the request was sent
     * @param {string} from "poll" or "post"
     */
    function noteFailedRequest(result, askedAt, from) {
      if (cspRefused || retired || unloading) return Promise.resolve(null);
      if (result.kind === "refused") return Promise.resolve(noteErrorStatus(result, from));
      openGap(askedAt);
      gap.last = result;
      return requests.askHealth().then(function (health) {
        return gap && !cspRefused && !retired ? judgeGap(health) : null;
      });
    }

    function noteErrorStatus(result, from) {
      if (from === "post" && syncParts.codeOf(result) === "PROTO_REVIEW_RETIRED") return retireReview();
      if (result.status === 401 || result.status === 403) {
        var code = decideFailureCode({ status: result.status });
        return raiseConnection(code, connectionDetail(code));
      }
      // The helper is answering, so it is not silent. A gap is about silence.
      endGap();
      if (standing === "HELPER_UNREACHABLE") {
        standing = null;
        lastFailure = null;
        onRecovered("HELPER_UNREACHABLE");
      }
      if (from === "post") judgeNotStored(syncParts.saidBy(result));
      return null;
    }

    // Posts answered with an error for the grace: the work is not being stored.
    function judgeNotStored(said) {
      if (notStoredTimer) clearTimeout(notStoredTimer);
      notStoredTimer = null;
      if (cspRefused || retired || !lastPostRefused || postFailingSince === null) return;
      var due = postFailingSince + OUTAGE_GRACE_MS;
      if (nowMs() < due) {
        // harness-allow-timer: the grace for posts the helper answers with an error.
        notStoredTimer = setTimeout(function () {
          notStoredTimer = null;
          judgeNotStored(said);
        }, due - nowMs());
        return;
      }
      if (postsStuck()) raiseConnection("SYNC_NOT_STORED", connectionDetail("SYNC_NOT_STORED", said));
    }

    function retireReview() {
      retired = true;
      state = STATE.REFUSED;
      endGap();
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = null;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      return raiseConnection("PROTO_REVIEW_RETIRED", connectionDetail("PROTO_REVIEW_RETIRED"));
    }

    function judgeGap(health) {
      var now = nowMs();
      if (!health.answered) {
        gap.silent = true;
        // It was up and refusing, and now it is silent: a gap of its own, with
        // its own grace, so a restart does not swap one chip for another.
        if (gap.wasUp && standing && standing !== "HELPER_UNREACHABLE") {
          var oldest = requests.oldestWaiting();
          gap.since = oldest === null ? now : Math.max(oldest, lastAcceptedAt);
          armGapTimer(gap.since + OUTAGE_GRACE_MS);
        }
      }
      // Up when last asked and up now, with a request in between that failed
      // at once: the helper turned it away. Not up when last asked: it has come
      // back, and the next real request says what it makes of this page.
      var failedAtOnce = gap.last.kind === "failed";
      var turnedAway = health.answered && gap.wasUp && failedAtOnce;
      var justBack = health.answered && !gap.wasUp && failedAtOnce;
      gap.wasUp = health.answered;

      if (health.addressKnown === false) {
        if (gap.unknownSince === null) gap.unknownSince = now;
        if (now - gap.unknownSince < ADDRESS_CONFIRM_MS) return null;
      } else {
        gap.unknownSince = null;
        // Posts refused with a status prove nothing about silence.
        var stuckSilently = postSilentSince !== null && now - postSilentSince >= OUTAGE_GRACE_MS && postsStuck();
        if (justBack || (now - gap.since < OUTAGE_GRACE_MS && !stuckSilently)) return null;
      }
      var code = decideFailureCode({ addressKnown: health.addressKnown, turnedAway: turnedAway });
      return raiseConnection(code, connectionDetail(code, syncParts.saidBy(gap.last)));
    }

    function onPolicyViolation(event) {
      // A policy that only reports blocks nothing.
      if (event.disposition === "report") return;
      var directive = String(event.effectiveDirective || event.violatedDirective || "");
      if (directive.indexOf("connect-src") !== 0) return;
      var blocked = String(event.blockedURI || "");
      if (blocked && helperOrigin && blocked.indexOf(helperOrigin) !== 0) return;
      cspRefused = true;
      state = STATE.REFUSED;
      // With connect-src closed the helper's state is unknowable, so whatever
      // the blocked requests were taken to mean is withdrawn and this stands
      // alone. The browser can reject the fetch before it sends this event.
      endGap();
      if (helperReachable === false) helperReachable = null;
      raiseConnection("CSP_REFUSED", connectionDetail("CSP_REFUSED"));
    }

    // -------------------------------------------------------------------------
    // Lifecycle
    // -------------------------------------------------------------------------

    // The secret this window kept from a previous page of the same review, if
    // any. Presenting it on the first claim is what turns a same-tab navigation
    // into a recognized heartbeat instead of a refused second window (D5).
    function loadPersistedSecret() {
      if (store && typeof store.sessionSecretFor === "function") {
        sessionSecret = store.sessionSecretFor(requireReview()) || null;
      }
      return sessionSecret;
    }

    // The claims are SEQUENCED. Two claims can be in flight at once (a
    // double-clicked "Review here", a takeover racing the heartbeat), and the
    // answers can come back in either order. Storing the older answer's secret
    // means the next heartbeat presents a secret the helper has already
    // replaced, and the reviewer's own window is refused as a second window.
    // A secret from a claim older than the one already applied is dropped.
    var claimSeq = 0;
    var appliedClaimSeq = 0;

    // THIS PAGE'S OWN TAG, on every claim it sends. Made here, kept only in this
    // document's memory, never in storage: a tag in localStorage could be read
    // by every tab of the origin, which is why the window id cannot do this job.
    // When a stalled helper grants a claim after this page gave up waiting on
    // it, the page never learns the secret, and its next claims carry none. The
    // tag is how the helper knows those claims are the page it granted, and
    // hands the same grant back instead of refusing this page as a second
    // window (test/unit/window_lost_first_answer.test.js).
    var claimNonce = record.randomId("claim");

    function rememberSecret(secret, seq) {
      if (typeof seq === "number") {
        if (seq < appliedClaimSeq) return sessionSecret;
        appliedClaimSeq = seq;
      }
      sessionSecret = secret || null;
      if (store && typeof store.rememberSessionSecret === "function") {
        store.rememberSessionSecret(requireReview(), sessionSecret);
      }
      return sessionSecret;
    }

    function start() {
      if (started) return Promise.resolve(lock);
      started = true;
      requireReview();
      loadPersistedSecret();

      if (doc && typeof doc.addEventListener === "function") {
        doc.addEventListener("securitypolicyviolation", onPolicyViolation);
      }
      if (win && typeof win.addEventListener === "function") {
        // Navigation and unload both commit immediately, with keepalive. R1
        // names navigation, so a link click cannot be a losing move.
        win.addEventListener("pagehide", commitOnUnload);
        win.addEventListener("beforeunload", mayLeave);
        win.addEventListener("pageshow", staysOpen);
      }

      watch.start();
      attention = watch.now();
      // ONE POLL AT LOAD, WHATEVER THE ATTENTION. The first answer records which
      // version of the file this page is showing (noteTargetMtime's baseline).
      // A page that loaded unfocused and waited to ask would record whatever
      // the file is by then, and a rebuild that landed in between would never
      // reload it: the reviewer switched to the terminal while a rebuild
      // reloaded the page, the agent rebuilt again, and they came back to the
      // older page for good (review, spec 20260928.01). The chain carries on
      // from this poll at the page's pace; hidden, it stops here.
      //
      // ONE SECOND IN, NOT AT ONCE, which is when the first poll always went.
      // Sent the instant the page boots, it raced two things that settle within
      // that second: the browser's CSP violation event, which arrives after the
      // blocked fetch has already failed, and the helper's 500ms mtime cache,
      // which can still hold the file's previous time and made the next poll
      // read as a rebuild. Its own timer, so going hidden in that second does
      // not cancel it.
      // harness-allow-timer: the load-time poll, POLL_INTERVAL_MS after boot.
      firstPollTimer = setTimeout(function () {
        firstPollTimer = null;
        if (lastPollAt || pollInFlight) return;
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
        runPoll();
      }, POLL_INTERVAL_MS);
      // THE VERSION CHECK COMES FIRST (design call 9). An older helper stores
      // run records with no allowlist and never projects new_blocks, so nothing
      // is posted to it: the page goes read-only with the failure shown. Only
      // then does anything a previous session left unacknowledged go out, which
      // is the whole of "re-posts on the next load".
      return checkHelperContract().then(function (older) {
        if (older) return lock;
        flush();
        return claimAtStart();
      });
    }

    function claimAtStart() {
      return store
        .claimWindow(requireReview())
        .then(function (got) {
          lock = {
            checked: true,
            acquired: got.acquired,
            holder: got.holder,
            reason: got.reason,
            refusedBy: got.acquired ? null : "lock",
            unchecked: got.unchecked === true
          };
          if (!got.acquired) {
            raise(got.failure);
            return lock;
          }
          // The client lock is held, so any second-window chip left in storage
          // from an earlier session is stale. Cleared here as well as in
          // parseClaim, because this half works with the helper down and it is
          // the only half a helperless page ever runs.
          onRecovered("SECOND_WINDOW_REFUSED");
          // The two shapes fail differently (D5): the lock above catches two
          // tabs sharing one storage bucket, and only the helper can see two
          // windows that cannot see each other's storage.
          return claimWithHelper();
        })
        .then(function (result) {
          // The uncovered case is said out loud only while it is ACTUAL: with
          // no helper granting claims, separate-storage windows are invisible
          // and the note earns its line. A helper that answered covers that
          // case, and a standing disclaimer under a working session is noise
          // the reviewer learns to ignore (Ken, 2026-08-18). The heartbeat
          // path keeps this current: it re-runs the claim, so the note comes
          // and goes with the helper.
          onLimit(lock.helperGranted ? null : overlay.LIMIT_SEPARATE_STORAGE_NO_HELPER);
          finalizeClaim();
          return result;
        });
    }

    // The window.claim request, in one place, so the initial claim, the
    // heartbeat, the liveness poll and the manual takeover all speak the same
    // wire. `body` decides which: a heartbeat carries the session_secret, a
    // takeover carries takeover:true, a first claim or liveness poll carries
    // neither.
    function claimRequest(body) {
      claimSeq += 1;
      var seq = claimSeq;
      // QUIET, on every claim this page sends: true while the page lacks focus
      // (visible beside something, or hidden) and the helper has offered the
      // slow beat. The helper then gives this holder
      // the longer staleness window, and the beat slows only after it was told
      // (toldQuiet). Never true against a helper that did not offer it.
      var quiet = attention !== ATTENTION.FOCUSED && quietHeartbeatMs !== null;
      body.quiet = quiet;
      body.claim_nonce = claimNonce;
      return requests
        .send("window.claim", { body: JSON.stringify(body), personWaits: body.takeover === true })
        .then(readClaim)
        .then(function (parsed) {
          // Which claim this answer belongs to, so a late answer cannot overwrite
          // a newer one's secret (see rememberSecret).
          parsed.seq = seq;
          // The slow beat is the helper's to offer, on every answer. An answer
          // without it is an older helper, and the page stays at the fast beat.
          if (parsed.kind !== "no_answer") quietHeartbeatMs = parsed.quietBeatMs;
          // THE HELPER HAS BEEN TOLD only when it GRANTED the latest claim.
          // Counting it at send time went wrong when the helper was replaced
          // during that one beat: the page slowed to five minutes while the
          // new helper held it for thirty seconds, and a second window could
          // take the review (review, spec 20260928.01). A failed or refused
          // beat leaves the last confirmed answer standing.
          if (parsed.kind === "granted" && seq === claimSeq) toldQuiet = quiet;
          return parsed;
        });
    }

    // What the answer says (review/sync/claim-answer.ts), and what it proves
    // about the connection. heartbeat() hands this to its callers, which read
    // `granted`, `refused` and the raw `body`.
    function readClaim(answer) {
      var claim = syncParts.parseClaimAnswer(answer);
      claim = Object.assign(
        { granted: claim.kind === "granted", refused: claim.kind === "refused", body: answer.body || {} },
        claim
      );
      if (claim.kind === "granted") {
        // A granted claim or heartbeat is an acknowledged exchange, so it is
        // proof of reachability just like a reply poll is.
        markReachable();
        // AND this window holds the review, so a second-window refusal is over.
        // A chip is restored from browser storage on every load and was trusted
        // as it stood, so a refusal from an earlier session (or from the moment
        // a reload raced its own outgoing page) stayed on the rail while the
        // reviewer was typing happily into the review it claimed was locked
        // (Ken, live, 2026-08-18). Every successful claim re-validates it. The
        // clear is a no-op when no such chip stands, so the heartbeat every ten
        // seconds costs nothing.
        onRecovered("SECOND_WINDOW_REFUSED");
        return claim;
      }
      var refused = claim.kind === "refused";
      // A REFUSED CLAIM IS STILL AN ANSWER, and it disproves two other chips.
      //
      // The helper replied with a body, so it is up; and this reply came back
      // through CORS carrying a token the origin check and the auth check both
      // let past, so neither the origin nor the token is the problem. Only the
      // ok branch above cleared those, and a refused window has no ok branch:
      // it stops its heartbeat and polls with claims that are answered and
      // refused, over and over, so nothing ever ran markReachable again.
      //
      // What that looked like: the reviewer sat in front of a chip telling them
      // to register an origin that was registered, while their agent worked
      // normally (the agent reaches the helper through the CLI, where there is
      // no origin check at all), and the sentence the chip offered them to hand
      // to that agent was a fix for a problem they did not have. The window
      // refusal underneath it was the real one, and it was saying so two chips
      // away (Ken, live, 2026-08-25).
      //
      // Deliberately only on THIS refusal. A claim refused for the token or the
      // origin is those chips being right, and clearing them would be the same
      // mistake pointed the other way.
      if (refused) {
        endGap();
        lastAcceptedAt = nowMs();
        helperReachable = true;
        if (standing && standing !== "CSP_REFUSED" && !retired) {
          var ended = standing;
          standing = null;
          onRecovered(ended);
        }
      }
      return claim;
    }

    function claimWithHelper() {
      // The first claim carries any secret this window kept from an earlier page
      // of this review (a same-tab navigation), so the helper recognizes it as
      // the holder's heartbeat rather than refusing it as a second window.
      return claimRequest({
        review: requireReview(),
        window_id: store.windowId,
        session_secret: sessionSecret || undefined,
        takeover: false
      }).then(function (parsed) {
        if (parsed.kind === "granted") {
          lock.helperGranted = true;
          rememberSecret(parsed.secret, parsed.seq);
          if (parsed.beatMs) heartbeatMs = parsed.beatMs;
          return lock;
        }
        if (parsed.kind === "refused") {
          lock.acquired = false;
          lock.refusedBy = "helper";
          lock.reason = parsed.reason;
          raise(failures.failure("SECOND_WINDOW_REFUSED", lock.reason));
          return lock;
        }
        // The helper being unreachable is not a refusal. Held optimistically; the
        // heartbeat will claim properly once the helper answers.
        lock.helperGranted = false;
        return lock;
      });
    }

    // -------------------------------------------------------------------------
    // The window-session state machine (D5)
    // -------------------------------------------------------------------------

    // -------------------------------------------------------------------------
    // The helper's service contract (design call 9)
    // -------------------------------------------------------------------------
    //
    // The architecture's "a new layer or CLI refuses an old helper": health is
    // read once at start, unauthenticated like askHealth. A helper that
    // reports an older service_contract is refused, and the page goes
    // read-only for good with HELPER_CONTRACT_OLDER on the rail. A newer helper
    // is fine (this page is the one behind), and a health answer with no
    // number, or none at all, is not a verdict: the page goes on as before and
    // the ordinary failure paths say what is wrong.
    var contractRefused = null;

    function checkHelperContract() {
      return requests.askHealth().then(function (health) {
        if (health.olderThanPage === null) return false;
        refuseOlderHelper(health.olderThanPage);
        return true;
      });
    }

    function refuseOlderHelper(live) {
      var failure = failures.failure(
        "HELPER_CONTRACT_OLDER",
        "the helper reports service contract " + live + "; this page needs " + protocol.SERVICE_CONTRACT
      );
      contractRefused = { message: failures.describe("HELPER_CONTRACT_OLDER").message, failure: failure };
      readOnly = true;
      stopHeartbeat();
      lock = { checked: true, acquired: false, holder: null, reason: contractRefused.message, refusedBy: "contract", unchecked: false };
      raise(failure);
      onRefused({ reason: contractRefused.message, refusedBy: "contract" });
    }

    function finalizeClaim() {
      if (!lock.acquired) {
        // Refused, by the client lock or the helper. READ-ONLY, and a light
        // liveness poll so the holder going quiet is still noticed here.
        enterReadOnly();
      } else {
        // Held. Start the heartbeat so the helper keeps seeing this window; a
        // holder that never re-posts loses its own review after STALE_AFTER_MS.
        startHeartbeat();
      }
    }

    function enterReadOnly() {
      if (readOnly) return;
      readOnly = true;
      stopHeartbeat();
      onRefused({ reason: lock.reason, refusedBy: lock.refusedBy });
      startLiveness();
    }

    // The read-only window becomes the holder: on auto-takeover (holder went
    // stale, granted by the liveness poll) or on the reviewer's Review-here.
    function becomeHolder(parsed) {
      if (contractRefused) return;
      readOnly = false;
      claimMisses = 0;
      rememberSecret(parsed.secret, parsed.seq);
      if (parsed.beatMs) heartbeatMs = parsed.beatMs;
      lock.acquired = true;
      lock.helperGranted = true;
      lock.refusedBy = null;
      lock.reason = null;
      lastFailure = null;
      stopLiveness();
      // Re-grab the client lock too, for the shared-storage case: the old holder
      // released it when it died or was deposed. Best-effort and unawaited.
      if (store && typeof store.claimWindow === "function") store.claimWindow(requireReview());
      startHeartbeat();
      recomputeStatus();
      onHeld();
    }

    /**
     * The reviewer's "Review here instead" (finding 12). It re-posts the claim
     * with takeover:true, which the helper honors for any token-bearing window
     * (NEW-2's decision: takeover is same-token-trusted, not secret-proven),
     * deposing even a live holder. On success this window becomes the holder.
     *
     * @returns {Promise<{ok: boolean, reason?: string}>}
     */
    function takeover() {
      // Review here instead cannot talk past the version check: the helper
      // itself is the problem, and only restarting it fixes that.
      if (contractRefused) return Promise.resolve({ ok: false, reason: contractRefused.message });
      return claimRequest({ review: requireReview(), window_id: store.windowId, takeover: true }).then(function (parsed) {
        if (parsed.kind === "granted") {
          becomeHolder(parsed);
          return { ok: true };
        }
        return { ok: false, reason: parsed.kind === "refused" ? parsed.reason : "the helper could not be reached" };
      });
    }

    /**
     * End review (D10): the reviewer chose the door on the rail.
     *
     * The outbox is drained to empty FIRST. The reviewer's last keystrokes are
     * ordinarily still behind the 750ms debounce at the moment they reach for
     * the door, and a review archived over them loses the last thing they
     * wrote. Everything else here is the ordinary mutating post: the route is
     * declared mutating with a review token, so headersFor already sends what
     * D11 checks.
     *
     * @returns {Promise<{ok: boolean, endedAt: ?string, outstandingKept: ?number, unsent: number, reason: ?string}>}
     */
    function endReview() {
      return drainOutbox().then(function (drained) {
        var unsent = (drained && drained.remaining) || 0;
        if (drained && drained.timedOut) {
          var waited = syncParts.saidBy({ kind: "timed_out", waitedMs: drained.waitedMs });
          return { ok: false, endedAt: null, outstandingKept: null, unsent: unsent, reason: waited };
        }
        var ask = { body: JSON.stringify({ review: requireReview() }), personWaits: true };
        return requests.send("review.end", ask).then(
          function (result) {
            if (result.kind === "ok") {
              markReachable();
              var body = result.body || {};
              return {
                ok: true,
                endedAt: body.ended_at || null,
                outstandingKept: typeof body.outstanding_kept === "number" ? body.outstanding_kept : null,
                // Nothing is lost when this is not zero: those events are in
                // browser storage and the next load posts them. The caller says
                // so rather than letting the reviewer assume everything landed.
                unsent: unsent,
                reason: null
              };
            }
            return {
              ok: false,
              endedAt: null,
              outstandingKept: null,
              unsent: unsent,
              reason: syncParts.saidBy(result) || "the helper could not be reached"
            };
          }
        );
      });
    }

    function startHeartbeat() {
      if (heartbeatTimer) return heartbeatTimer;
      return scheduleHeartbeat();
    }

    /**
     * The wait until the next beat. The fast beat while focused. Without focus
     * (visible or hidden), the helper's slow "still open" beat, but only once
     * the helper has been told this tab is quiet: until then it would call
     * this holder gone after its ordinary 30 seconds, so the beat that tells
     * it goes at the fast pace.
     *
     * WHY A VISIBLE PAGE GOES QUIET TOO, rather than its 30 second reply poll
     * counting as the claim. A poll every 30 seconds against a 30 second claim
     * window lapses on any late answer, so the window would have to stretch
     * anyway, and the reply poll is a GET that carries no session secret: it
     * would need the secret in its query string to prove it is the holder.
     * The quiet window is already the helper's, already restored after a
     * restart, and already has one holder at a time. The cost is the one a
     * hidden tab already pays: a page that crashes while unfocused holds its
     * review for up to 390 seconds. Closing it, and Review here instead, still
     * free it at once.
     */
    function heartbeatDelay() {
      if (attention !== ATTENTION.FOCUSED && toldQuiet && quietHeartbeatMs !== null) return quietHeartbeatMs;
      return heartbeatMs;
    }

    // Bumped whenever the beat is stopped, so an answer that lands after the
    // stop (a goodbye, a lost review) cannot restart it.
    var heartbeatGen = 0;

    function scheduleHeartbeat() {
      if (heartbeatTimer) clearTimeout(heartbeatTimer);
      var gen = heartbeatGen;
      // harness-allow-timer: the holder's heartbeat. The helper calls a holder
      // lost after its staleness window of silence, so re-posting the claim on
      // this cadence is what keeps this window the holder (finding 2). A chain
      // rather than an interval, because the pace changes with focus.
      // The next beat is timed from the ANSWER, because whether it may be slow
      // depends on whether the helper granted this one (toldQuiet).
      heartbeatTimer = setTimeout(function () {
        heartbeatTimer = null;
        var next = function () {
          if (gen !== heartbeatGen || heartbeatTimer || readOnly || !lock.acquired || !started) return;
          scheduleHeartbeat();
        };
        postHeartbeat().then(next, next);
      }, heartbeatDelay());
      return heartbeatTimer;
    }

    function stopHeartbeat() {
      heartbeatGen += 1;
      if (heartbeatTimer) clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
      if (claimRetryTimer) clearTimeout(claimRetryTimer);
      claimRetryTimer = null;
    }

    /**
     * Give up the review, because another window has it.
     *
     * The only path from holding to read-only. It is behind the miss counter for
     * every refusal except an explicit deposition, because closing the
     * reviewer's open comment boxes for a helper that is merely being replaced
     * is the loss this whole debounce exists to stop.
     */
    function loseTheReview(reason) {
      lock.acquired = false;
      lock.refusedBy = "helper";
      lock.reason = reason;
      raise(failures.failure("SECOND_WINDOW_REFUSED", lock.reason));
      recomputeStatus();
      enterReadOnly();
    }

    /** Try the heartbeat again sooner than the next beat, during a bad patch. */
    function retryHeartbeatSoon() {
      if (claimRetryTimer || readOnly || !lock.acquired) return null;
      // harness-allow-timer: the faster retry that makes three consecutive
      // misses take about three seconds instead of thirty.
      claimRetryTimer = setTimeout(function () {
        claimRetryTimer = null;
        postHeartbeat();
      }, CLAIM_RETRY_MS);
      return claimRetryTimer;
    }

    // One beat at a time. The retry and the return of focus can both ask while a
    // slow answer to the last one is still on its way, and it answers for them.
    var beatInFlight = null;
    function postHeartbeat() {
      if (beatInFlight) return beatInFlight;
      var done = function () {
        beatInFlight = null;
      };
      beatInFlight = beat();
      beatInFlight.then(done, done);
      return beatInFlight;
    }

    function beat() {
      return claimRequest({
        review: requireReview(),
        window_id: store.windowId,
        session_secret: sessionSecret,
        takeover: false
      }).then(function (parsed) {
        if (parsed.kind === "granted") {
          lock.helperGranted = true;
          claimMisses = 0;
          if (parsed.secret) rememberSecret(parsed.secret, parsed.seq);
          // The helper is covering separate-storage windows again, so the
          // named limit stops being actual and its note comes down.
          onLimit(null);
          return parsed;
        }
        if (parsed.kind === "refused" && parsed.deposed) {
          // A person in another window pressed Review here instead. Nothing
          // ambiguous about it, and nothing to wait for.
          claimMisses = 0;
          loseTheReview(parsed.reason);
          return parsed;
        }
        claimMisses += 1;
        if (parsed.kind === "refused") {
          if (claimMisses >= CLAIM_MISSES_BEFORE_READ_ONLY) {
            claimMisses = 0;
            loseTheReview(parsed.reason);
            return parsed;
          }
          // A refusal that may just be a helper that has not read the session
          // table yet. Ask again shortly before believing it.
          retryHeartbeatSoon();
          return parsed;
        }
        // Unreachable: keep the heartbeat running and try again next tick. The
        // uncovered case is actual for as long as this lasts, so the note is up.
        lock.helperGranted = false;
        onLimit(overlay.LIMIT_SEPARATE_STORAGE_NO_HELPER);
        // Asking again in a second is for a reviewer who is working here. A tab
        // without focus, with the helper down, waits for its next beat, or it
        // would ask every second for as long as nobody is looking.
        if (attention === ATTENTION.FOCUSED) retryHeartbeatSoon();
        return parsed;
      });
    }

    function startLiveness() {
      if (livenessTimer) return livenessTimer;
      return scheduleLiveness();
    }

    function scheduleLiveness() {
      if (livenessTimer) clearTimeout(livenessTimer);
      livenessTimer = null;
      // Nobody is working in it, so nobody is waiting to take the review over.
      // The re-ask stops while the page lacks focus (visible beside something,
      // or hidden), and gaining focus asks at once (onAttention).
      if (attention !== ATTENTION.FOCUSED) return null;
      // harness-allow-timer: the refused window's liveness poll. It re-attempts
      // the claim with takeover:false; while the holder is alive it is refused
      // and nothing happens, but once the holder goes stale the helper grants it
      // and this becomes D5's auto-takeover (NEW-2).
      livenessTimer = setTimeout(function () {
        livenessTimer = null;
        pollLiveness();
        if (readOnly) scheduleLiveness();
      }, heartbeatMs);
      return livenessTimer;
    }

    function stopLiveness() {
      if (livenessTimer) clearTimeout(livenessTimer);
      livenessTimer = null;
    }

    var livenessInFlight = false;
    function pollLiveness() {
      if (livenessInFlight) return;
      livenessInFlight = true;
      claimRequest({ review: requireReview(), window_id: store.windowId, takeover: false }).then(function (parsed) {
        livenessInFlight = false;
        if (parsed.kind === "granted") becomeHolder(parsed);
      });
    }

    /**
     * Hand the review back on the way out.
     *
     * A window used to lose the review only by GOING QUIET, and the helper waited
     * out STALE_AFTER_MS before believing it.
     *
     * NOT the same-tab reload, which was already fine: the page that comes back
     * reads the outgoing page's secret out of storage and is recognized as the
     * same holder (see loadPersistedSecret). The paths that were broken are the
     * ones with no shared storage to inherit that secret through, and the one a
     * reviewer actually meets is a served page whose ADDRESS CHANGES under them,
     * because the server that served it restarted on a new port. Different
     * origin, different storage, no secret: a stranger asking for a review that a
     * page which no longer exists still holds, refused until the clock runs out
     * (Ken, live, 2026-08-25).
     *
     * Keepalive, like the flush beside it: the document is going away and an
     * ordinary fetch dies with it. The body is two short strings, so it is never
     * near the keepalive size limit that the flush has to guard against.
     *
     * ONLY WITH THE SECRET. It is what proves this window is the holder, and the
     * helper ignores a release without it. A window that never held the review
     * has no secret and therefore says nothing here, which is right: it has
     * nothing to give back.
     */
    function releaseOnUnload() {
      if (!sessionSecret) return null;
      if (readOnly) return null;
      // THE BEAT STOPS FIRST. A heartbeat is a claim, and a claim that lands
      // after the goodbye finds no holder and is granted: the page that just
      // left takes the review back on its way out the door, and holds it for the
      // full staleness clock because nothing is alive to beat for it again. The
      // release then looks like it did nothing, which is how this was found.
      stopHeartbeat();
      stopLiveness();
      var body = JSON.stringify({ review: requireReview(), session_secret: sessionSecret });
      // The secret dies with the page either way. Dropping it here too means a
      // bfcache restore re-claims from scratch rather than heartbeating with a
      // secret the helper has already forgotten.
      sessionSecret = null;
      return requests.send("window.release", { body: body, keepalive: true });
    }

    // BEFOREUNLOAD SAYS THE PAGE MAY LEAVE, NOT THAT IT DOES. A mail link, a
    // download and an empty answer all fire it and the page stays. So the words
    // go out as if it were leaving, and the review is kept: handing it back here
    // let a second window take it while this one was still being typed in.
    function mayLeave() {
      // The flag goes up FIRST. The editing surface commits the open edit before
      // it calls in here, and that commit queues its event on the ordinary
      // debounce; whenever that timer fires, flush() has to already know the
      // document is leaving so the cap and the keepalive header apply to it.
      unloading = true;
      return flush({ unload: true });
    }

    function commitOnUnload() {
      gone = true;
      var flushed = mayLeave();
      // AFTER the flush is started, not before. The reviewer's last keystrokes
      // are the thing that must not be lost; the goodbye is a courtesy to the
      // next window, and a release that beat the flush out the door would hand
      // the review on while this page still had words to send.
      var settled = releaseOnUnload();
      // BOTH HALVES IN THE RETURNED PROMISE, and the flush's own answer is
      // still what it resolves to. The pagehide listener ignores the return, so
      // a real unload is unchanged: nothing is awaited and nothing is delayed.
      // The one caller that CAN wait is the browser harness, which says the
      // page's goodbye for it at teardown because a browser context torn down
      // by the driver never fires pagehide, and the review then stays held for
      // the full staleness clock while the next spec is refused as a second
      // window.
      return Promise.all([flushed, settled]).then(function (both) {
        return both[0];
      });
    }

    // A page restored from the bfcache, or one that stayed after beforeunload, is
    // a live document again: real failures have to be audible from here on. A
    // key, a press or a pointer move is what says that it stayed. No clock does:
    // the next page may be slow to come.
    function staysOpen() {
      unloading = false;
      gone = false;
      // The document is alive after all. Anything the unload rules held back
      // (an oversize body) gets an ordinary flush again, with no cap on it.
      if (pendingCount() > 0) scheduleFlush(0);
    }

    function stop() {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearTimeout(pollTimer);
      if (firstPollTimer) clearTimeout(firstPollTimer);
      firstPollTimer = null;
      reloader.stop();
      endGap();
      requests.stop();
      watch.stop();
      if (notStoredTimer) clearTimeout(notStoredTimer);
      notStoredTimer = null;
      stopHeartbeat();
      stopLiveness();
      debounceTimer = null;
      retryTimer = null;
      pollTimer = null;
      if (doc && typeof doc.removeEventListener === "function") {
        doc.removeEventListener("securitypolicyviolation", onPolicyViolation);
      }
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("pagehide", commitOnUnload);
        win.removeEventListener("beforeunload", mayLeave);
        win.removeEventListener("pageshow", staysOpen);
      }
      if (store) store.releaseWindow(review);
      started = false;
      return true;
    }

    function statusOf() {
      return Object.assign(reloader.report(), {
        state: state,
        status: status,
        queued: pendingCount(),
        cursor: cursor,
        stampCarriable: stampCarriable,
        agentLiveness: agentLiveness,
        readOnly: readOnly,
        attention: attention,
        polling: !!pollTimer || pollInFlight,
        heartbeatInMs: heartbeatTimer ? heartbeatDelay() : null,
        toldQuiet: toldQuiet,
        cspRefused: cspRefused,
        lastFailure: lastFailure ? lastFailure.code : null,
        counters: Object.assign({ timeouts: requests.timeouts() }, counters)
      });
    }

    return {
      STATE: STATE,
      BACKOFF_MS: BACKOFF_MS,
      REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS,
      POLL_INTERVAL_MS: POLL_INTERVAL_MS,
      start: start,
      stop: stop,
      recordItem: recordItem,
      /** The helper's answer, or null while nothing has been heard. */
      stampCarriable: function () {
        return stampCarriable;
      },
      deleteItem: deleteItem,
      closeItem: closeItem,
      markReplySeen: markReplySeen,
      /** The RUN_EVENT_REFUSED failure an item carries, or null. */
      refusalFor: function (itemId) {
        requireReview();
        return refusals.refusalFor(itemId);
      },
      eventFor: eventFor,
      flush: flush,
      flushNow: flushNow,
      drainOutbox: drainOutbox,
      commitOnUnload: commitOnUnload,
      mayLeave: mayLeave,
      takeover: takeover,
      endReview: endReview,
      // Exposed so a test can drive one beat instead of waiting ten seconds for
      // the timer. The harness forbids arbitrary sleeps, and the whole point of
      // the miss counter is what happens across several beats in a row.
      heartbeat: postHeartbeat,
      claimMisses: function () {
        return claimMisses;
      },
      isReadOnly: function () {
        return readOnly;
      },
      poll: poll,
      readRecords: readRecords,
      noteTargetMtime: reloader.noteTargetMtime,
      noteAgentLiveness: noteAgentLiveness,
      agentLiveness: function () { return agentLiveness; },
      repliesSeen: function () {
        return repliesSeen.slice();
      },
      lockState: function () {
        return lock;
      },
      status: statusOf
    };
  }

  return Object.assign({}, reloadParts, {
    STATE: STATE,
    BACKOFF_MS: BACKOFF_MS,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS,
    OUTAGE_GRACE_MS: OUTAGE_GRACE_MS,
    POLL_INTERVAL_MS: POLL_INTERVAL_MS,
    RETURN_EVENTS: RETURN_EVENTS,
    VISIBLE_POLL_INTERVAL_MS: VISIBLE_POLL_INTERVAL_MS,
    ATTENTION: ATTENTION,
    attentionOf: attentionOf,
    isAway: isAway,
    pollIntervalFor: pollIntervalFor,
    decideFailureCode: decideFailureCode,
    createSync: createSync
  });
});
