/*
 * read-when: Changing how reviews, tokens and session ownership are created, or when a second window is refused.
 */

// Reviews: creating one, minting its token, registering its origins, and
// holding the one session that owns it.
//
// Owner: 1A. `add` (3B) is a thin caller of this; the Phase 1 path is the real
// one, not a temporary fake, because 1A's own done bar and 1B's storage keying
// both need a real review and a real token a whole phase before `add` exists.
//
// Architecture D11 (the page proves itself) and D5 (the second window).
//
// THE TOKEN IS PER REVIEW. Not per machine and not per run. It is readable by
// any script on the reviewed page, which is exactly why it is scoped this way: a
// leak opens one review's feedback and never the machine. It PERSISTS across
// helper restarts, because rotating it would orphan a page mid-review and every
// sync would 401 forever, which is the never-lose-work posture broken by its own
// security control.
//
// ORIGINS ARE A SET, NOT A STRING. Browser storage is partitioned by origin and
// no key choice changes that, so `localhost` and `127.0.0.1` are physically
// separate buckets. The helper is the thing that unifies a review across them:
// one review id, several registered origins, one events.jsonl with every record
// exactly once. The file:// case registers the literal origin "null", which is
// what a browser sends from a page opened off disk (see the 1A spike in D11).
//
// ONE SESSION PER REVIEW, WITH A HEARTBEAT. A second window is refused, and the
// refusal does NOT disclose the holder's window id: a window that merely knows
// the holder's id must not be able to pass itself off as the holder's heartbeat
// (that was a live replay hole). Instead the grant hands the holder a server-
// minted SESSION SECRET, and only a request carrying that secret is recognized
// as the holder's continued possession. A holder whose heartbeat has been quiet
// for thirty seconds has lost the review, and the next window takes over rather
// than being locked out: a reviewer shut out of their own review after a crash
// is a work-losing outcome in a tool whose whole thesis is never losing work.
//
// TAKEOVER IS A SAME-TOKEN-TRUSTED ACTION, not a secret-proven one. Every
// window.claim already passes D11's per-review token check, and D11 says the
// token is the working trust factor. So any window holding the token may take
// over: automatically once the holder goes stale, or on the reviewer's explicit
// "Review here instead", which deposes even a live holder. The session secret is
// required only to be recognized as the CURRENT holder on a heartbeat; it is not
// asked of a takeover, because a taking-over window is a different window that
// never had the holder's secret. This keeps at most one live window while making
// "knows the holder's id" no longer mean "is the holder".
//
// Node-only.

"use strict";

var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var manifest = require("../shared/manifest.js");
var elapsed = require("../shared/elapsed.js");
var stateDir = require("./state_dir.js");
var healModule = require("./heal.js");
var rebuildModule = require("./rebuild.js");
var pageRoutesModule = require("./page_routes.js");
var reviewFiles = require("./review_files.js");
var reviewFormatModule = require("../shared/review_format.js");

// The built layer the healer copies beside a healed page.
var BUNDLE_PATH = path.join(__dirname, "..", "..", manifest.BUNDLE_OUTPUT);

// The owner of a review from before agent sessions existed.
var LEGACY_OWNER = "legacy";

var TOKEN_BYTES = 32;

// The holder tells the helper it is still there on this cadence, and the helper
// calls a holder lost after this silence. The gap between them is deliberate: a
// holder gets two missed beats before anyone can take its review.
var HEARTBEAT_SECONDS = 10;
var STALE_AFTER_MS = 30 * 1000;

// A QUIET HOLDER (spec 20260928.01). A page whose window has lost focus
// (visible beside something, or hidden) polls slowly or not at all and only
// says "still open" every QUIET_HEARTBEAT_SECONDS, and it
// says `quiet: true` on the claim before it slows down. The helper gives such
// a holder the longer window: the five minute beat, plus a minute because
// Chrome wakes a long-hidden tab's timers only once a minute, plus the same 30
// seconds of slack a focused holder gets. The page can only say yes or no;
// the numbers are the helper's.
//
// What it costs: a tab that crashes or is force-quit while unfocused holds its
// review for up to QUIET_STALE_AFTER_MS before another window takes it on its
// own. Closing the tab still frees it at once (the goodbye), and "Review here
// instead" still takes it at once.
var QUIET_HEARTBEAT_SECONDS = 300;
var QUIET_STALE_AFTER_MS = 390 * 1000;

function staleAfterFor(holder) {
  return holder && holder.quiet === true ? QUIET_STALE_AFTER_MS : STALE_AFTER_MS;
}

/** "30 seconds", or "7 minutes" for anything two minutes or longer. */
function waitPhrase(ms) {
  var seconds = Math.ceil(ms / 1000);
  if (seconds < 120) return seconds + " seconds";
  return Math.ceil(seconds / 60) + " minutes";
}

// THE SESSION TABLE OUTLIVES THE PROCESS. It used to be memory only, and the
// helper is replaced whenever the code on disk is newer than the running
// process, which on a working day is several times an hour. Each replacement
// handed the reviewer's open page to a helper that had never heard of it: the
// page's heartbeat carried a secret nobody held, so it was read as a second
// window while the (empty) holder slot looked alive, the page dropped to
// read-only under the reviewer's open comment boxes, and thirty seconds later
// it "took over from a holder whose heartbeat had been quiet", which was
// itself. Seen on review r4915e2d5d632 on 2026-09-10, and twice more the same
// night. Writing the table to the state directory on every change, and reading
// it back at startup, makes a restart invisible to a page that is still there.
//
// The window a CLI command calls "somebody is using this helper right now".
// Longer than STALE_AFTER_MS on purpose: losing the review after thirty quiet
// seconds is a decision about one page, while replacing the process is a
// decision about every page on the machine, and it deserves the more cautious
// number.
var LIVE_WINDOW_MS = 120 * 1000;

// How long a released secret is still recognized as the one that just said
// goodbye. See `released` below: this only has to outlast the requests that
// were already on the wire when the release went out, which is milliseconds on
// a quiet machine and a good deal longer on a loaded one.
var RELEASE_GRACE_MS = 5 * 1000;

// A REVIEW MINTED AFTER THIS HELPER STARTED IS ON DISK BUT NOT IN MEMORY, and
// there is no create-review route to tell the helper about it (on purpose). The
// helper therefore looks on disk once for a review it is asked about and does
// not hold, which is what lets `add` stop bouncing a running helper that may be
// holding somebody else's live review.
//
// The look is triggered by a request that has NOT proved anything yet: the token
// check happens after it, because an unknown review has no token to check
// against. So it is bounded on both axes rather than trusted:
//
//   - one look per unknown id per RESCAN_INTERVAL_MS, so hammering one id costs
//     one readdir every few seconds and nothing in between,
//   - at most RESCAN_TRACKED_MAX ids remembered, oldest evicted, so hammering
//     invented ids cannot grow the map. An evicted id can look again, which is
//     the ceiling: a flood of distinct ids costs one small stat per interval per
//     tracked id, never a walk of the whole directory.
//
// The path rules are state_dir's, unchanged: a safe id, resolved inside the
// state root, no symlink at any level, and the directory must be owner-only.
var RESCAN_INTERVAL_MS = 3000;
var RESCAN_TRACKED_MAX = 64;

function mintToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString("hex");
}

// The per-session secret the holder proves possession with on every heartbeat.
// Unguessable, minted server-side on the grant, never disclosed in a refusal.
function mintSessionSecret() {
  return crypto.randomBytes(24).toString("hex");
}

// Constant-time secret compare, so "does this request carry the holder's secret"
// leaks nothing through timing. Unequal lengths are simply not equal.
function secretsMatch(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** A fresh review id, in the safe character set, because it is a path component. */
function mintReviewId() {
  return "r" + crypto.randomBytes(6).toString("hex");
}

function nowMs() {
  return Date.now();
}

/**
 * The review registry for one state directory.
 *
 * @param {{dir: string, log: object, now?: () => number}} options
 *   `log` is the event log from log.js. `now` is injectable so the stale-holder
 *   rule can be tested without waiting thirty seconds.
 */
function createReviews(options) {
  var opts = options || {};
  if (!opts.dir) throw new Error("createReviews: dir is required");
  if (!opts.log) throw new Error("createReviews: log is required");
  var dir = opts.dir;
  var log = opts.log;
  var clock = typeof opts.now === "function" ? opts.now : nowMs;

  // id -> { id, token, origins: [...], created_at }
  var reviews = Object.create(null);
  // id -> { window_id, since, last_seen }
  var sessions = Object.create(null);

  // THE SECRET OF THE WINDOW THAT JUST SAID GOODBYE, id -> { secret, at }.
  //
  // A page unloading sends its goodbye and dies, and whatever it already had on
  // the wire lands afterwards. The helper used to read one of those late
  // arrivals, a heartbeat carrying the secret of the holder it had just
  // removed, as a stranger asking for a review nobody held, and granted it with
  // a FRESH secret. Nobody alive had that secret: the window it was minted for
  // was already gone, so the next page in that tab presented the secret it had
  // inherited, did not match, and was refused as a second window with one
  // window open. It is D5's own failure mode, arriving through a request that
  // was sent before the goodbye and processed after it.
  //
  // So a release leaves this behind for a moment. A claim carrying the released
  // secret is the same session either way, the dying page or the one that
  // replaced it in the same tab, and it is re-seated with THAT SAME SECRET
  // rather than a new one, so both halves of the pair still recognize it. The
  // secret is never disclosed to anyone but the holder, so nothing else can
  // present it.
  //
  // In memory only, like the liveness facts beside it. A helper that restarts
  // holds no sessions at all, so the first window to ask is granted anyway.
  var released = Object.create(null);

  /**
   * Is this the secret of the window that released the review a moment ago?
   */
  function wasJustReleased(reviewId, secret) {
    var mark = released[reviewId];
    if (!mark) return false;
    if (clock() - mark.at > RELEASE_GRACE_MS) {
      delete released[reviewId];
      return false;
    }
    return secretsMatch(mark.secret, secret);
  }

  function metaFor(reviewId) {
    return stateDir.metaPath(dir, reviewId);
  }

  function persist(review) {
    stateDir.ensureReviewDir(dir, review.id);
    stateDir.writeAtomic(metaFor(review.id), JSON.stringify(review, null, 2) + "\n");
    reviewFiles.wrote(dir, review.id);
    return review;
  }

  /** Read every review already on disk, so tokens survive a restart. */
  function loadFromDisk() {
    var step = loading(Infinity);
    while (!step.next().done) { /* all of it, now */ }
    return reviews;
  }

  /**
   * The same, stopping after each `count` reviews: the helper answers between
   * two of them while it starts. The files are read once, by review_files.js,
   * which the helper goes on to answer page loads from.
   */
  function* loading(count) {
    var root = stateDir.reviewsRoot(dir);
    if (!fs.existsSync(root)) return;
    var files = reviewFiles.worldOf(dir);
    yield* files.filling(count);
    var entries = fs.readdirSync(root, { withFileTypes: true });
    for (var i = 0; i < entries.length; i += 1) {
      loadEntry(entries[i], files);
      if ((i + 1) % count === 0) yield;
    }
  }

  function loadEntry(entry, files) {
    if (!entry.isDirectory()) return;
    if (!protocol.isSafeId(entry.name)) {
      log.helperLog("ignoring a review directory whose name is not a safe id: " + JSON.stringify(entry.name));
      return;
    }
    var known = files.held(entry.name);
    if (known && known.token) return hold(entry.name, known);
    // Nothing usable was read: find out why, and recover what can be.
    readFromDisk(entry.name);
  }

  // Reviews that are on disk and could not be read, with the reason. A file
  // that cannot be opened for a moment (no file handles left, say) is not a
  // damaged one: the log does not know the pages, the source or --only, so
  // making the review again from it would lose them for good. It is left as it
  // is, read again when asked for, and never given a new token (create).
  var unread = new Map();

  function readFromDisk(id) {
    unread.delete(id);
    var metaPath;
    try {
      metaPath = metaFor(id);
    } catch (err) {
      log.helperLog("ignoring a review directory the path rules refuse: " + err.message);
      return;
    }
    var text;
    try {
      text = fs.readFileSync(metaPath, "utf8");
    } catch (err) {
      if (err.code === "ENOENT") {
        // No meta at all, but a directory named like a review. Its log may still
        // hold everything needed to bring it back. Fail loud, then recover.
        recoverFromLog(id, "its " + stateDir.FILES.meta + " is missing", null);
        return;
      }
      unread.set(id, err.message);
      loud("review " + id + ": its " + stateDir.FILES.meta + " could not be read just now (" + err.message +
        "). Nothing was changed, and it is read again when it is asked for");
      return;
    }
    var parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      // NEW-3: a damaged meta.json used to silently de-register the whole
      // review, leaving its edits unreachable in events.jsonl. That is exactly
      // the silent loss this tool exists to remove. Fail LOUD (the operator
      // sees it) and recover the token and origins from the append-only log.
      loud("review " + id + " has a damaged " + stateDir.FILES.meta + " (" + err.message + ")");
      recoverFromLog(id, "its " + stateDir.FILES.meta + " is corrupt", text);
      return;
    }
    if (parsed && typeof parsed.token === "string" && parsed.token) {
      hold(id, parsed);
    } else {
      loud("review " + id + " has a " + stateDir.FILES.meta + " with no usable token");
      recoverFromLog(id, "its " + stateDir.FILES.meta + " carries no token", text);
    }
  }

  /** What the registry holds of a meta.json. */
  function hold(id, parsed) {
    reviews[id] = {
      id: id,
      token: parsed.token,
      origins: Array.isArray(parsed.origins) ? parsed.origins.slice() : [],
      // Absent in every meta.json written before path-matching existed, and
      // null is the right answer there: an old review never matches by path.
      target_path: typeof parsed.target_path === "string" ? parsed.target_path : null,
      // Every page ever added to this review, so path-matching keeps finding
      // all of them and the reload watcher does not follow only the last.
      target_paths: Array.isArray(parsed.target_paths) ? parsed.target_paths.slice() : [],
      source_path: typeof parsed.source_path === "string" ? parsed.source_path : null,
      source_paths: Array.isArray(parsed.source_paths) ? parsed.source_paths.slice() : undefined,
      agent_session_id: typeof parsed.agent_session_id === "string" ? parsed.agent_session_id : "legacy",
      only_recorded_pages: parsed.only_recorded_pages === true,
      notes: parsed.notes === true,
      created_at: parsed.created_at || new Date().toISOString(),
      // When site.bind last stamped it: "newest" for the page rule is the
      // later of this and created_at (src/service/page_routes.js).
      served_at: typeof parsed.served_at === "string" ? parsed.served_at : null,
      // `lahe review retire`: the review answers on no page and takes no events.
      retired_at: typeof parsed.retired_at === "string" ? parsed.retired_at : undefined
    };
  }

  // A startup problem the operator must see, not a quiet diagnostic line. It goes
  // to the helper log AND to stderr, because a review that vanished on restart is
  // the kind of thing someone has to notice.
  function loud(message) {
    log.helperLog("STARTUP ERROR: " + message);
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error("[lahe] STARTUP ERROR: " + message);
    }
  }

  // Rebuild a review's registration from its append-only log when meta.json is
  // gone or corrupt. The token rides the REVIEW_CREATED event, origins ride the
  // ORIGIN_REGISTERED events. If the log has neither, the review's edits are
  // genuinely unreachable, and that is said loudly rather than swallowed.
  // `damaged` is what the old meta.json held, kept beside the new one: it may
  // still name the pages, which the log does not.
  function recoverFromLog(reviewId, why, damaged) {
    var events;
    try {
      events = log.read(reviewId);
    } catch (err) {
      unread.set(reviewId, err.message);
      loud("review " + reviewId + " could not be recovered (" + why + "): the log is unreadable (" + err.message + ")");
      return null;
    }
    var token = null;
    var origins = [];
    var createdAt = null;
    var agentSessionId = "legacy";
    events.forEach(function (event) {
      var type = event[protocol.EVENT_FIELD.EVENT];
      if (type === protocol.EVENT.REVIEW_CREATED) {
        if (event.token && typeof event.token === "string") token = event.token;
        if (typeof event.agent_session_id === "string") agentSessionId = event.agent_session_id;
        if (!createdAt) createdAt = event[protocol.EVENT_FIELD.TS] || null;
      } else if (type === protocol.EVENT.REVIEW_ADOPTED) {
        if (typeof event.agent_session_id === "string") agentSessionId = event.agent_session_id;
      } else if (type === protocol.EVENT.ORIGIN_REGISTERED) {
        var origin = event.origin || (event.payload && event.payload.origin);
        if (typeof origin === "string" && origins.indexOf(origin) === -1) origins.push(origin);
      } else if (type === protocol.EVENT.ORIGIN_REMOVED) {
        // Applied in order with origin.registered, so a restarted static
        // server's old port stays refused after a rebuild from the log, and an
        // origin registered again later is held again.
        var removed = event.origin || (event.payload && event.payload.origin);
        var at = origins.indexOf(removed);
        if (at !== -1) origins.splice(at, 1);
      }
    });
    if (!token) {
      loud(
        "review " +
          reviewId +
          " could not be recovered (" +
          why +
          "): the log has no REVIEW_CREATED token, so its edits are unreachable"
      );
      return null;
    }
    var recovered = {
      id: reviewId,
      token: token,
      origins: origins,
      agent_session_id: agentSessionId,
      created_at: createdAt || new Date().toISOString()
    };
    reviews[reviewId] = recovered;
    // Re-persist a clean meta so the next restart is not another recovery.
    try {
      if (damaged !== null) stateDir.writeAtomic(metaFor(reviewId) + ".damaged", damaged);
      persist(recovered);
    } catch (err) {
      loud("review " + reviewId + " was recovered from its log but its " + stateDir.FILES.meta + " could not be rewritten (" + err.message + ")");
    }
    log.helperLog("review " + reviewId + " recovered from its log after " + why);
    return recovered;
  }

  function get(reviewId) {
    return Object.prototype.hasOwnProperty.call(reviews, reviewId) ? reviews[reviewId] : null;
  }

  // ---------------------------------------------------------------------------
  // Learning a review that was minted after this helper started
  // ---------------------------------------------------------------------------

  // id -> the clock reading of the last look. Insertion-ordered, so the oldest
  // entry is the first key, which is what the eviction below takes.
  var rescanAttempts = new Map();

  /**
   * Is this directory owner-only?
   *
   * The state root and every review folder under it are created 0700 by
   * state_dir.ensureDir. A folder under the root that is readable by anyone else
   * was not put there the way this helper puts things there, so it is not read.
   * POSIX only: Windows does not carry these bits and reports whatever it likes.
   */
  function ownerOnly(target) {
    if (process.platform === "win32") return true;
    try {
      return (fs.statSync(target).mode & 0o077) === 0;
    } catch (err) {
      return false;
    }
  }

  /**
   * Read ONE review off disk, by id, or return null.
   *
   * Deliberately narrower than loadFromDisk: it reads meta.json and nothing
   * else, and it does NOT run the log recovery. Recovery is a startup act with
   * loud output; an unauthenticated request must not be able to drive it.
   */
  function loadOne(reviewId) {
    var metaPath;
    var folder;
    try {
      folder = stateDir.reviewDir(dir, reviewId);
      metaPath = stateDir.metaPath(dir, reviewId);
    } catch (err) {
      // A path rule refused it: an unsafe id, an escape, or a symlink.
      log.helperLog("not learning review " + JSON.stringify(reviewId) + ": " + err.message);
      return null;
    }
    if (!fs.existsSync(metaPath)) return null;
    if (!ownerOnly(folder)) {
      log.helperLog("not learning review " + JSON.stringify(reviewId) + ": its folder is not owner-only");
      return null;
    }
    var parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    } catch (err) {
      log.helperLog("not learning review " + JSON.stringify(reviewId) + ": its " + stateDir.FILES.meta + " is unreadable (" + err.message + ")");
      return null;
    }
    if (!parsed || typeof parsed.token !== "string" || !parsed.token) {
      log.helperLog("not learning review " + JSON.stringify(reviewId) + ": its " + stateDir.FILES.meta + " carries no token");
      return null;
    }
    reviews[reviewId] = {
      id: reviewId,
      token: parsed.token,
      origins: Array.isArray(parsed.origins) ? parsed.origins.slice() : [],
      target_path: typeof parsed.target_path === "string" ? parsed.target_path : null,
      target_paths: Array.isArray(parsed.target_paths) ? parsed.target_paths.slice() : [],
      source_path: typeof parsed.source_path === "string" ? parsed.source_path : null,
      source_paths: Array.isArray(parsed.source_paths) ? parsed.source_paths.slice() : undefined,
      agent_session_id: typeof parsed.agent_session_id === "string" ? parsed.agent_session_id : "legacy",
      only_recorded_pages: parsed.only_recorded_pages === true,
      notes: parsed.notes === true,
      created_at: parsed.created_at || new Date().toISOString(),
      served_at: typeof parsed.served_at === "string" ? parsed.served_at : null,
      retired_at: typeof parsed.retired_at === "string" ? parsed.retired_at : undefined
    };
    log.helperLog("review " + reviewId + " learned from disk without a restart");
    // The readiness file is how every CLI command on the machine finds a
    // review's token, so it is rewritten the moment the set of reviews changes.
    // Skipping this would leave service.json quietly wrong.
    if (lastReadyDetails) writeReadyFile(lastReadyDetails);
    return reviews[reviewId];
  }

  /**
   * The review this id names, looking on disk once if it is not in memory.
   *
   * Free when the review is already held, which is every ordinary request.
   *
   * @param {string} reviewId
   * @returns {object|null} the review, or null if there is nothing to learn
   */
  function ensureKnown(reviewId) {
    if (typeof reviewId !== "string" || !reviewId) return null;
    var held = get(reviewId);
    if (held) return held;
    if (!protocol.isSafeId(reviewId)) return null;

    var at = clock();
    var last = rescanAttempts.get(reviewId);
    if (last !== undefined && at - last < RESCAN_INTERVAL_MS) return null;
    if (rescanAttempts.size >= RESCAN_TRACKED_MAX) {
      var oldest = rescanAttempts.keys().next();
      if (!oldest.done) rescanAttempts.delete(oldest.value);
    }
    rescanAttempts.set(reviewId, at);
    return loadOne(reviewId);
  }

  function list() {
    return Object.keys(reviews).sort();
  }

  /**
   * Create a review, or return the one that already exists under that id.
   *
   * Creating is idempotent on purpose: `serve` is idempotent (0A-wire's Q1) and
   * `add` calls this, so running add twice must not mint a second token for the
   * same review and silently invalidate the page already open on the first.
   *
   * @param {{id?: string, origins?: string[]}} [input]
   */
  function create(input) {
    var spec = input || {};
    var id = spec.id || mintReviewId();
    stateDir.assertSafeReviewId(id);

    if (!get(id) && unread.has(id)) readFromDisk(id);
    var existing = get(id);
    if (!existing && unread.has(id)) {
      throw new Error("review " + id + " is on disk and could not be read (" + unread.get(id) + "). Nothing was changed. Run the command again");
    }
    if (existing) {
      // A Library pick-up of a review from before sessions takes it into the
      // agent's session (adopt). Only a legacy review: a real owner stands.
      if (spec.adopt === true && typeof spec.agent_session_id === "string" && existing.agent_session_id === LEGACY_OWNER) {
        adopt(id, spec.agent_session_id);
      }
      if (
        typeof spec.agent_session_id === "string" &&
        existing.agent_session_id !== spec.agent_session_id
      ) {
        throw new Error(
          "review " + id + " belongs to agent session " + existing.agent_session_id +
            ", not " + spec.agent_session_id
        );
      }
      (spec.origins || []).forEach(function (origin) {
        registerOrigin(id, origin);
      });
      recordPaths(id, spec);
      // Narrowing only, never widening: see isolate().
      if (spec.only_recorded_pages === true) isolate(id);
      return existing;
    }

    var review = {
      id: id,
      token: mintToken(),
      origins: [],
      // Where this review's page lives, so a rebuild that strips the script
      // line does not splinter one document into three reviews. See recordPaths.
      target_path: typeof spec.target_path === "string" ? spec.target_path : null,
      target_paths: typeof spec.target_path === "string" && spec.target_path ? [spec.target_path] : [],
      source_path: typeof spec.source_path === "string" ? spec.source_path : null,
      agent_session_id: typeof spec.agent_session_id === "string" ? spec.agent_session_id : "legacy",
      // `lahe review <page> --only`: this review is about the page it was given
      // and nothing else in that page's folder. The static server reads it off
      // meta.json and refuses to borrow this review for a page it never
      // recorded (src/service/static_servers.js).
      only_recorded_pages: spec.only_recorded_pages === true,
      // `lahe write`: a notes review, whose long sittings are not proofread
      // (docs/features/20260928.01_free_writing, plan PQ3). Set when the review
      // is created and never after: it rides the created event, which is what
      // the projection folds, so meta.json and review.json cannot disagree.
      notes: spec.notes === true,
      created_at: new Date().toISOString()
    };
    reviews[id] = review;
    persist(review);

    log.append(id, [
      protocol.newEvent({
        event: protocol.EVENT.REVIEW_CREATED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: id,
        // The token rides the created event too, not only meta.json, so a
        // corrupt meta on restart can be recovered from the append-only log
        // instead of orphaning the whole review's edits (NEW-3). events.jsonl is
        // owner-only, the same class of secret as meta.json; the no-token rule is
        // about the diagnostic helper.log, not the source-of-truth log.
        payload: review.notes
          ? { token: review.token, agent_session_id: review.agent_session_id, notes: true }
          : { token: review.token, agent_session_id: review.agent_session_id }
      })
    ]);
    log.helperLog("review " + id + " created");

    (spec.origins || []).forEach(function (origin) {
      registerOrigin(id, origin);
    });
    return review;
  }

  /**
   * Take a review from before sessions (owner "legacy") into an agent session.
   * Once: meta.json says the new owner and the log records a review.adopted
   * event, so a lost meta is recovered with the same owner. Adopting into the
   * session that already owns it is a no-op. A review with a real session is
   * refused: its owner never changes here.
   */
  function adopt(reviewId, sessionId) {
    var review = get(reviewId);
    if (!review) throw new Error("no review " + reviewId);
    if (typeof sessionId !== "string" || !protocol.isSafeId(sessionId) || sessionId === LEGACY_OWNER) {
      throw new Error("adopt needs an agent session id");
    }
    if (review.agent_session_id === sessionId) return review;
    if (review.agent_session_id !== LEGACY_OWNER) {
      throw new Error("review " + reviewId + " belongs to agent session " + review.agent_session_id + ", not " + sessionId);
    }
    review.agent_session_id = sessionId;
    persist(review);
    log.append(reviewId, [
      protocol.newEvent({
        event: protocol.EVENT.REVIEW_ADOPTED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: reviewId,
        payload: { agent_session_id: sessionId }
      })
    ]);
    log.helperLog("review " + reviewId + " adopted into agent session " + sessionId);
    if (lastReadyDetails) writeReadyFile(lastReadyDetails);
    return review;
  }

  /**
   * Add an origin to a review's set.
   *
   * The set is what makes one review span `localhost` and `127.0.0.1`. Adding
   * the same origin twice is a no-op and not an error, because `add` run twice
   * against one dev server is ordinary.
   */
  function registerOrigin(reviewId, origin) {
    var review = get(reviewId);
    if (!review) throw new Error("registerOrigin: no review named " + JSON.stringify(reviewId));
    var value = origin === null || origin === undefined || origin === "" ? "null" : String(origin);
    if (review.origins.indexOf(value) !== -1) return review;
    review.origins.push(value);
    persist(review);
    log.append(reviewId, [
      protocol.newEvent({
        event: protocol.EVENT.ORIGIN_REGISTERED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: reviewId,
        payload: { origin: value }
      })
    ]);
    log.helperLog("review " + reviewId + " registered origin " + value);
    // service.json lists each review's origins, and it is how the CLI commands
    // (`add` and `status`) know what this helper holds. An
    // origin registered while the helper is running has to reach it, or `add`
    // would keep believing the origin is missing and writing it again.
    if (lastReadyDetails) writeReadyFile(lastReadyDetails);
    return review;
  }

  /**
   * Take one origin off a review's set.
   *
   * ONLY A PLAIN LOOPBACK HTTP ORIGIN. The one caller is a restarted static
   * server dropping its own earlier ports (static_servers.createCatalogOps),
   * and the architecture's rule is that nothing else is ever removed: not a
   * dev server's https origin, not a named host, not the file origin "null".
   * The guard is here too, so a caller that computes the wrong list cannot
   * widen that rule.
   *
   * Removing an origin the review does not hold is a no-op, like registering
   * one it already holds.
   */
  function removeOrigin(reviewId, origin) {
    var review = get(reviewId);
    if (!review) throw new Error("removeOrigin: no review named " + JSON.stringify(reviewId));
    var value = String(origin);
    if (!protocol.isLoopbackPortOrigin(value)) {
      throw new Error("removeOrigin: only a loopback http origin is ever removed, not " + JSON.stringify(value));
    }
    var at = review.origins.indexOf(value);
    if (at === -1) return review;
    review.origins.splice(at, 1);
    persist(review);
    log.append(reviewId, [
      protocol.newEvent({
        event: protocol.EVENT.ORIGIN_REMOVED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: reviewId,
        payload: { origin: value }
      })
    ]);
    log.helperLog("review " + reviewId + " removed stale origin " + value);
    if (lastReadyDetails) writeReadyFile(lastReadyDetails);
    return review;
  }

  /**
   * Remember which page this review is of.
   *
   * IDENTITY USED TO LIVE ONLY IN THE SCRIPT LINE INSIDE THE PAGE. Rebuild the
   * page and the line is gone, so the next `add` minted a new review and the
   * history of one document ended up split across three of them. The resolved
   * absolute target path (and the --source path, when one was given) is written
   * into meta.json here, and `add` looks through it before minting. Old meta
   * files have neither field and simply never match, which is the intended
   * fallback rather than a migration.
   *
   * ONE REVIEW IS OFTEN SEVERAL PAGES. A scalar target_path meant every `add`
   * overwrote the last one: the reload watcher then pointed at whichever page
   * was added most recently, and path-matching only ever found that one, so a
   * multi-page review splintered into new reviews as the reviewer moved around.
   * So target paths accumulate in `target_paths`, newest last and deduped.
   * `target_path` stays as the most recent one, because `add` reads that field
   * off meta.json (reviewMatchingPath) and old meta files carry only it.
   *
   * @param {string} reviewId
   * @param {{target_path?: string|null, source_path?: string|null}} paths
   */
  /**
   * Narrow a review to the pages it actually recorded (`lahe review --only`).
   *
   * ONE DIRECTION ONLY, and that is the whole design. Narrowing is the reviewer
   * noticing what else is in the folder they pointed at. Widening is the one
   * move a script that read the token off the script tag would want to make,
   * and review.write is reachable with exactly that token (see D11's residuals
   * and the route's own note), so there is no way back out through this. A
   * review that should be wide again is a new review.
   *
   * @param {string} reviewId
   * @returns {boolean} whether the review is isolated now
   */
  function isolate(reviewId) {
    var review = get(reviewId);
    if (!review) return false;
    if (review.only_recorded_pages === true) return true;
    review.only_recorded_pages = true;
    persist(review);
    log.helperLog("review " + reviewId + " is limited to the pages it recorded (--only)");
    return true;
  }

  /**
   * Is this a notes review? A review.write carrying `notes: true`
   * (protocol.acceptsNotesFlag) asks this. The marker is set only when the
   * review is created, so a review that is not one stays as it is: `lahe
   * write` mints a new review rather than turn an existing one into notes.
   *
   * @returns {boolean}
   */
  /**
   * Stamp a review as re-served (stable addresses): `lahe review`, `lahe
   * write` and the Library's Open each do it through site.bind, so the most
   * recent explicit act decides which review a page's rail belongs to.
   */
  function stampServed(reviewId, at) {
    var review = get(reviewId);
    if (!review) throw new Error("stampServed: no review named " + JSON.stringify(reviewId));
    review.served_at = typeof at === "string" ? at : new Date(clock()).toISOString();
    persist(review);
    return review;
  }

  /**
   * The helper serves this review's pages now: stamp it as served, so it is
   * the review that answers on its page, and drop the page-server origins it
   * carried, so an old port is no longer a credential. site.bind and the
   * Library's Open both do this.
   */
  function stampServedByHelper(reviewId, at) {
    var review = stampServed(reviewId, at);
    review.origins.filter(protocol.isLoopbackPortOrigin).forEach(function (origin) {
      removeOrigin(reviewId, origin);
    });
    return review;
  }

  function isNotes(reviewId) {
    var review = get(reviewId);
    return !!review && review.notes === true;
  }

  /** The main-checkout copy of a source whose worktree is gone, or null (page_routes.js, the move). */
  function movedCopyOfSource(source) {
    try {
      return pageRoutesModule.movedCopyOf(dir, source);
    } catch (err) {
      return null;
    }
  }

  function realOrNullHere(file) {
    try { return fs.realpathSync.native(file); } catch (err) { return null; }
  }

  /** The new file a gone first source pairs with, or null (page_routes.js, a page that moved). */
  function pairedFirstSource(review) {
    try {
      return pageRoutesModule.movedFileOf(dir, review, review.source_path);
    } catch (err) {
      return null;
    }
  }

  /**
   * Is `next` the file a gone first source is now? Its worktree's main copy
   * (spec 20261015.01 R7), or the new file it pairs with (spec 20261017.01
   * R5a). `next` must already be in source_paths: a pair is a later source.
   */
  function firstSourceMovedTo(review, next) {
    if (!review.source_path || review.source_path === next) return false;
    var real = realOrNullHere(next) || path.resolve(next);
    if (!fs.existsSync(review.source_path) && movedCopyOfSource(review.source_path) === real) return true;
    return pairedFirstSource(review) === real;
  }

  /**
   * A GONE FIRST SOURCE, settled once its pair has an address. `lahe review`
   * records the new path before it binds the new file's site, and a pair must
   * be a page a site serves, so site.bind asks again here. True when the
   * first source changed.
   */
  function settleFirstSource(reviewId) {
    var review = get(reviewId);
    if (!review || !review.source_path || !Array.isArray(review.source_paths)) return false;
    var paired = pairedFirstSource(review);
    if (!paired) return false;
    var next = null;
    review.source_paths.some(function (one) {
      if (typeof one !== "string" || one === review.source_path) return false;
      if ((realOrNullHere(one) || path.resolve(one)) !== paired) return false;
      next = one;
      return true;
    });
    if (!next) return false;
    review.source_path = next;
    persist(review);
    return true;
  }

  function recordPaths(reviewId, paths) {
    var review = get(reviewId);
    if (!review) return null;
    var p = paths || {};
    var changed = false;
    if (typeof p.target_path === "string" && p.target_path) {
      if (review.target_path !== p.target_path) {
        review.target_path = p.target_path;
        changed = true;
      }
      if (!Array.isArray(review.target_paths)) review.target_paths = [];
      if (review.target_paths.indexOf(p.target_path) === -1) {
        review.target_paths.push(p.target_path);
        changed = true;
      }
    }
    // EVERY SOURCE IS KEPT. One review per file can add a second Markdown
    // source to a review (a linked document added to the linking review), and
    // replacing source_path took the first page's rail and re-render away.
    // source_path stays the first; source_paths lists them all.
    //
    // A FIRST SOURCE THAT IS GONE is replaced by ITS OWN MOVED COPY: the main
    // copy of a removed worktree's file (spec 20261015.01 R7), or the new file
    // a moved source pairs with (spec 20261017.01 R5a). The readers that look
    // only at source_path (rebuild, the Library) then read a file that is
    // there. Any other new source (a linked document) is only added to the
    // list. The old path stays in the list.
    if (typeof p.source_path === "string" && p.source_path) {
      if (!Array.isArray(review.source_paths)) review.source_paths = review.source_path ? [review.source_path] : [];
      if (review.source_paths.indexOf(p.source_path) === -1) {
        review.source_paths.push(p.source_path);
        changed = true;
      }
      if (!review.source_path) {
        review.source_path = p.source_path;
        changed = true;
      } else if (firstSourceMovedTo(review, p.source_path)) {
        review.source_path = p.source_path;
        changed = true;
      }
    }
    if (changed) persist(review);
    return review;
  }

  /**
   * The SOURCE this review's page is built from, as `add --source` recorded it,
   * or null.
   *
   * Read by the reply poll so the browser can be told whether that source could
   * hold a `data-lahe-id` at all. A Markdown source cannot, and a page check
   * that did not know it reopened every handled edit of every Markdown review
   * once (2026-09-14).
   */
  function sourcePath(reviewId) {
    var review = get(reviewId);
    if (!review) return null;
    return typeof review.source_path === "string" && review.source_path ? review.source_path : null;
  }

  /**
   * Every page recorded for this review, newest last.
   *
   * The source template is NOT one of them: it is what the page is built FROM,
   * so watching it fires the reload before the built page has changed.
   */
  function targetPathsOf(review) {
    var out = Array.isArray(review.target_paths) ? review.target_paths.slice() : [];
    // Reviews created before target_paths existed, and reviews whose meta was
    // written by `add` on disk, carry the scalar only.
    if (typeof review.target_path === "string" && review.target_path && out.indexOf(review.target_path) === -1) {
      out.push(review.target_path);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Has the reviewed FILE changed on disk?
  // ---------------------------------------------------------------------------
  //
  // R36 says the page updates itself as the agent lands changes, and D7 assumed
  // the serving environment supplies that refresh (a dev server hot-reloads, and
  // the agent's landed change arrives as a repaint). The dominant real case is a
  // built static page behind a plain http server, which reloads nothing ever, so
  // R36 shipped unmet there: the reviewer had to be told to press reload. This
  // is the missing TRIGGER. The survival half (replay of their outstanding work
  // over the agent's landed changes) is D7's pass and already runs on load.
  //
  // A cheap fs.stat when asked, not a watcher. The library asks once a second on
  // its reply poll, one stat per review per second is nothing, and a watcher
  // would mean fd lifetimes, rename handling, and a restart story for a fact
  // that is one syscall to recompute. The TTL is there so several requests in
  // one tick share a stat, not to make it cheap enough to do at all.
  //
  // Fail soft: a review with no recorded path, a file the build deleted, or a
  // stat that throws all answer null. This number is a convenience on top of a
  // route the reviewer's page depends on, and it may never cost them that route.
  var MTIME_TTL_MS = 500;
  var mtimeCache = Object.create(null);

  // The same stat, extended: when the file it looked at came back from a build
  // without this review's script line, the healer puts the line back before the
  // mtime is reported, so the reload the page is about to do lands on a page
  // that carries the library again. See src/server/sites/heal.ts for the rules.
  var healer = healModule.createHealer({ log: log, bundle: BUNDLE_PATH, now: clock });

  // And the same stat, extended again: a review whose page LAHE renders from
  // Markdown has its page re-rendered here, before the mtime is read, whenever
  // the Markdown is newer than the render. That is what makes the reload happen
  // for an agent that edited the source and did not rerun the review command.
  // It is the only way the page ever moves for that agent, so it must not be
  // conditional on anything the agent does. See src/service/rebuild.js.
  var rebuilder = rebuildModule.createRebuilder({ dir: dir, log: log });

  /**
   * The origin the healed script line names the helper by.
   *
   * The port comes from what this helper bound (writeReadyFile is told it when
   * the listener is up), and falls back to the default, which is the port `add`
   * writes onto every line it has ever written. The host is the loopback one the
   * whole tool speaks on; a helper is never remote.
   */
  function helperOrigin() {
    var port = lastReadyDetails && lastReadyDetails.port ? lastReadyDetails.port : protocol.DEFAULT_PORT;
    return "http://" + protocol.DEFAULT_HOST + ":" + port;
  }

  /**
   * The page file a folder review's browser pathname names, or null.
   *
   * A FOLDER REVIEW RECORDS THE FOLDER (`lahe review <folder>`), and a folder's
   * modification time is useless as a reload trigger: it moves when a stray
   * file appears beside the pages and stands still when a page's own text is
   * rewritten, which is the change the reviewer is waiting to see. The page
   * asking is a real file under that folder and the poll already carries its
   * pathname, so that file is what gets stat'ed.
   *
   * Null for anything that is not a folder target, and for any pathname that
   * does not land strictly inside it: the containment check is the same shape
   * the static server applies to a request, and for the same reason.
   *
   * @param {string} target a recorded target path
   * @param {string|null} pagePath the requesting browser's location.pathname
   * @returns {string|null}
   */
  function pageUnderFolder(target, pagePath) {
    if (typeof pagePath !== "string" || !pagePath) return null;
    try {
      if (!fs.statSync(target).isDirectory()) return null;
    } catch (error) {
      return null;
    }
    var decoded;
    try {
      decoded = decodeURIComponent(pagePath);
    } catch (error) {
      // A malformed escape is not a page identity.
      return null;
    }
    var relative = decoded.replace(/\\/g, "/").replace(/^\/+/, "");
    // The folder's own URL is its index, which is what `lahe review <folder>`
    // prints as the open link.
    if (!relative || relative.charAt(relative.length - 1) === "/") relative += "index.html";
    var resolved = path.resolve(target, relative);
    if (resolved.indexOf(target + path.sep) !== 0) return null;
    return resolved;
  }

  /** The one retained filesystem target represented by a browser pathname. */
  function targetForPage(paths, pagePath) {
    if (paths.length === 1) return paths[0];
    if (typeof pagePath !== "string" || !pagePath) return null;

    var decoded = pagePath;
    try {
      decoded = decodeURIComponent(pagePath);
    } catch (error) {
      // A malformed escape is simply not a target identity. The poll still
      // heals every retained page below, but reports no cross-page mtime.
    }
    var page = decoded.replace(/\\/g, "/");
    var variants = [page];
    if (page.charAt(page.length - 1) === "/") variants.push(page + "index.html", page + "index.htm");

    var matches = paths.filter(function (target) {
      var normalized = String(target).replace(/\\/g, "/");
      return variants.some(function (variant) {
        if (!variant) return false;
        return (
          normalized === variant ||
          normalized === variant.replace(/^\//, "") ||
          normalized.slice(-variant.length) === variant
        );
      });
    });
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * The requesting page's modification time, as an ISO string, or null.
   *
   * Every retained page is still considered for script-line healing. Only the
   * value returned to the browser is page-specific, so rebuilding page A can
   * repair A without telling an open page B that B itself changed.
   *
   * @param {string} reviewId
   * @param {string|null} pagePath the requesting browser's location.pathname
   * @returns {string|null} null when the request cannot be mapped uniquely, the
   *   file is gone, or the stat failed for any reason at all
   */
  function targetMtime(reviewId, pagePath, pageOrigin) {
    var review = get(reviewId);
    if (!review) return null;
    // A PAGE ON A STABLE ADDRESS names its own file: the registry maps its
    // origin and path the way the server did when it served it, so a sibling
    // page or a Markdown source reloads on its own file. The re-render still
    // runs first, so the artifact an older address reads stays current too.
    // STAT ONLY: a site's page gets its script line in the response.
    var siteFile = pageRoutesModule.fileForPage(dir, pageOrigin, pagePath);
    // WHILE A RENDER IS BEING DRAWN the number is the version the page shows,
    // here and for a linked page: the page reloads once, onto the new render.
    if (siteFile && !reviewFormatModule.isLinkedPage(pagePath)) {
      try {
        rebuilder.refresh(review);
      } catch (error) {
        log.helperLog("review " + review.id + ": the re-render trigger threw and was ignored: " + error.message);
      }
      return pageRoutesModule.pageTime(siteFile);
    }
    // A LINKED DOCUMENT RELOADS ON ITS OWN FILE (spec 20260922.02, requirement
    // 7). A page under a /.lahe-source/ mount rides the review of the page that
    // linked to it, and targetForPage below would map it to that review's own
    // target: the linked page would reload when the hub changed and never when
    // it did. So its path goes through the same mount lookup that names its
    // file in review.json, and that file is stat'ed. STAT ONLY, NEVER HEAL: the
    // script line goes into the response, and a linked file is somebody's own
    // document. A path the lookup cannot vouch for reloads nothing.
    if (reviewFormatModule.isLinkedPage(pagePath)) {
      var linkedFile = linkedFileOf(review.id, pagePath);
      return linkedFile ? pageRoutesModule.pageTime(linkedFile) : null;
    }
    var paths = targetPathsOf(review);
    if (paths.length === 0) return null;
    // THE PAGE IS PART OF THE CACHE KEY. A folder review resolves each poll to a
    // different file, and there is one cache slot per review: without the page
    // in the key, two pages of one folder polling inside the same window read
    // each other's answer, and page two reloads for page one's edit.
    var key = paths.join("\n") + "\n#page:" + (typeof pagePath === "string" ? pagePath : "");
    var cached = mtimeCache[reviewId];
    var now = clock();
    var selected = targetForPage(paths, pagePath);
    if (cached && cached.key === key && now - cached.at < MTIME_TTL_MS) {
      return selected && Object.prototype.hasOwnProperty.call(cached.byPath, selected)
        ? cached.byPath[selected]
        : null;
    }
    // BEFORE THE STAT, NEVER AFTER IT. The number reported below has to be the
    // new render's, or the page polls once more before it reloads and the
    // reviewer sees a page that is one beat behind. Fail soft is the rebuilder's
    // own rule; the try is the second guard on it, because nothing in here may
    // cost the page the route it depends on.
    try {
      rebuilder.refresh(review);
    } catch (error) {
      log.helperLog("review " + review.id + ": the re-render trigger threw and was ignored: " + error.message);
    }
    var byPath = Object.create(null);
    var newest = null;
    paths.forEach(function (target) {
      var at;
      var folderPage = pageUnderFolder(target, pagePath);
      if (folderPage) {
        // STAT ONLY, NEVER HEAL. A folder review's pages have no script line on
        // disk to repair: it goes into the response, put there by the server
        // that serves the folder. Writing one here would put a review id and a
        // live token into the reviewer's own working tree, in a file they never
        // asked to enroll.
        at = healModule.fileMtimeIso(folderPage);
      } else {
        at = healer.consider({
          path: target,
          review: review.id,
          token: review.token,
          helperOrigin: helperOrigin(),
          servedBy: function () {
            return servedByStaticServer(review, target);
          }
        });
      }
      byPath[target] = at;
      if (at && (!newest || at > newest)) newest = at;
    });
    mtimeCache[reviewId] = { key: key, at: now, byPath: byPath };
    // Old callers and old pages did not send page_path. Keep the original
    // single-page contract, but fail closed for an ambiguous multi-page review
    // instead of making one page reload for another page's write.
    if (!selected) return paths.length === 1 ? newest : null;
    return byPath[selected] || null;
  }

  /** The linked document a page path names for this review, or null. */
  function linkedFileOf(reviewId, pagePath) {
    try {
      return pageRoutesModule.linkedFileForPage(dir, reviewId, pagePath);
    } catch (error) {
      return null;
    }
  }

  /** True while the Markdown page asking is being drawn again. */
  function pageIsBehind(reviewId, pagePath, pageOrigin) {
    var review = get(reviewId);
    if (!review) return false;
    var file = reviewFormatModule.isLinkedPage(pagePath)
      ? linkedFileOf(review.id, pagePath)
      : pageRoutesModule.fileForPage(dir, pageOrigin, pagePath);
    return !!file && pageRoutesModule.isBehind(file);
  }

  /**
   * Is this page's script line already going into every response?
   *
   * A review `lahe review` owns the server for gets its tag injected at serve
   * time, and the file on disk is left alone: that is what keeps a review id
   * and a per-review token out of the reviewer's working tree. The healer asks
   * this before it writes anything.
   *
   * Fails soft toward healing. A page missing its rail is a review the reviewer
   * cannot use; a redundant tag on disk is untidy. Given a doubtful answer,
   * take the untidy one.
   */
  function servedByStaticServer(review, target) {
    try {
      return pageRoutesModule.servesFile(dir, target);
    } catch (error) {
      return false;
    }
  }

  /**
   * When this helper last put a stripped script line back for a review, as an
   * ISO string, or null.
   *
   * In memory only, like the liveness fact beside it: it says what happened in
   * this helper's lifetime, and a number persisted across a restart would be a
   * claim about a session nobody is in any more. `lahe status` reads it through
   * review.read.
   */
  function lastHealAt(reviewId) {
    return healer.lastHealAt(reviewId);
  }

  // ---------------------------------------------------------------------------
  // Liveness: when did this review's PAGE last say anything?
  // ---------------------------------------------------------------------------
  //
  // The question a reviewer kept asking out loud mid-session was "are you
  // getting my edits?", and neither side could answer it. This is the helper's
  // half of the answer: the instant of the last authenticated request from the
  // LIBRARY (x-lahe-client: layer) for each review. Only the layer counts, so a
  // CLI command asking about a review cannot make the page look connected.
  //
  // In memory only, on purpose. It is a fact about right now, and a number
  // persisted across a restart would be a stale claim that a page is connected.
  // `lahe status` reads it through review.read, and says "unknown" rather than
  // guessing when no helper is up.
  var lastSeen = Object.create(null);

  function touch(reviewId, client) {
    if (client !== protocol.CLIENT_LAYER) return null;
    if (!Object.prototype.hasOwnProperty.call(reviews, reviewId)) return null;
    lastSeen[reviewId] = new Date().toISOString();
    return lastSeen[reviewId];
  }

  /** The last time the page checked in, as an ISO string, or null. */
  function lastSeenAt(reviewId) {
    if (Object.prototype.hasOwnProperty.call(lastSeen, reviewId)) return lastSeen[reviewId];
    // A RESTARTED HELPER HAS NOT HEARD FROM THE PAGE YET, and an unfocused page
    // only beats every five minutes. The session table restored from
    // windows.json knows when the holder last spoke, so `lahe status` says
    // that rather than "no page has connected" while a page is open.
    var holder = sessions[reviewId];
    if (holder && typeof holder.last_seen === "number") return new Date(holder.last_seen).toISOString();
    return null;
  }

  /**
   * The config protocol.checkRequest reads, holding the one review a request
   * names: a copy of every review's origins for each request grew with the
   * machine's reviews.
   *
   * One shape, built here, so the check block never grows a second idea of what
   * a registered review looks like.
   */
  function configOf(reviewId) {
    var review = get(reviewId);
    var out = { reviews: {} };
    if (review) out.reviews[reviewId] = { token: review.token, origins: review.origins.slice() };
    return out;
  }

  /** Has any review registered this origin? */
  function originHeld(origin) {
    return Object.keys(reviews).some(function (id) { return reviews[id].origins.indexOf(origin) !== -1; });
  }

  /**
   * The readiness file: the port, the pid, and every review's token.
   *
   * Written beside and renamed, owner-only. This is both the "I am up" signal
   * and the way anything else on the machine learns a review's token, so it is
   * written AFTER the listener is bound, never before: a readiness file that
   * arrives before the socket is a lie a test will race.
   */
  // What the last writeReadyFile was told: the port and the start instant. Held
  // so the file can be rewritten when the set of reviews changes without the
  // caller having to hand those two facts over again.
  var lastReadyDetails = null;

  function writeReadyFile(details) {
    var d = details || {};
    lastReadyDetails = {
      port: d.port,
      started_at: d.started_at || new Date().toISOString(),
      pages: d.pages || null,
      always_on: d.always_on === true,
      install: d.install || null
    };
    var payload = {
      port: lastReadyDetails.port,
      pid: process.pid,
      started_at: lastReadyDetails.started_at,
      api: protocol.API_VERSION,
      service_contract: protocol.SERVICE_CONTRACT,
      reviews: {}
    };
    // Stable addresses: the pages port, the printed ending and why, so the CLI
    // and `lahe status` report what the running helper is doing.
    if (lastReadyDetails.pages) payload.pages = lastReadyDetails.pages;
    // Stable addresses, install: whether a login item runs this helper, and
    // what it is, for `lahe status` to print.
    payload.always_on = lastReadyDetails.always_on;
    if (lastReadyDetails.install) payload.install = lastReadyDetails.install;
    Object.keys(reviews).forEach(function (id) {
      payload.reviews[id] = {
        token: reviews[id].token,
        origins: reviews[id].origins.slice(),
        agent_session_id: reviews[id].agent_session_id || "legacy"
      };
    });
    stateDir.ensureDir(dir);
    stateDir.writeAtomic(stateDir.readyPath(dir), JSON.stringify(payload, null, 2) + "\n");
    return payload;
  }

  // ---------------------------------------------------------------------------
  // The one session per review
  // ---------------------------------------------------------------------------

  /**
   * How long the holder has had this review, in words a reviewer reads.
   *
   * The refusal text is shown on the rail, and a raw ISO timestamp ("holding it
   * since 2026-08-18T02:48:36.137Z") is machine output in a sentence meant for a
   * person. The wording itself lives in src/shared/elapsed.js, because the RAIL
   * says the same thing about the same holder and two spellings of one fact is
   * how the helper and the page ended up disagreeing on screen. The `since`
   * field of the refusal is untouched: that one IS for machines.
   */
  // ---------------------------------------------------------------------------
  // The session table on disk
  // ---------------------------------------------------------------------------

  /**
   * Write the session table to the state directory.
   *
   * Called on every change of holder and on every heartbeat, because last_seen
   * is the whole value of the file: a table whose timestamps stopped a helper
   * lifetime ago says a page is live when nobody is there. One small atomic
   * write per holder per heartbeat interval, which is one write every ten
   * seconds per open page.
   *
   * Fails soft. A helper that cannot write this file still runs the review; it
   * only loses the ability to survive its own replacement, which is exactly the
   * state everything was in before this existed.
   */
  function saveSessions() {
    var payload = { version: 1, saved_at: new Date().toISOString(), sessions: {} };
    Object.keys(sessions).forEach(function (id) {
      var holder = sessions[id];
      payload.sessions[id] = {
        window_id: holder.window_id,
        session_secret: holder.session_secret,
        since: holder.since,
        since_ms: holder.since_ms,
        last_seen: holder.last_seen,
        quiet: holder.quiet === true,
        deposed_secret: holder.deposed_secret || null,
        unconfirmed: holder.unconfirmed === true,
        claim_nonce: holder.unconfirmed === true && holder.claim_nonce ? holder.claim_nonce : null
      };
    });
    try {
      stateDir.ensureDir(dir);
      stateDir.writeAtomic(stateDir.windowsPath(dir), JSON.stringify(payload, null, 2) + "\n");
    } catch (err) {
      log.helperLog("could not write the window session table: " + err.message);
    }
    return payload;
  }

  /**
   * Read the session table back, dropping holders that already went quiet.
   *
   * A holder whose last_seen is older than STALE_AFTER_MS at load time has lost
   * the review by the ordinary rule, so it is not restored: the first window to
   * ask gets it, which is what would have happened had the helper never stopped.
   * A holder inside the window is restored WITH ITS SECRET, and that is the
   * whole point: the page still open out there is carrying that secret on every
   * heartbeat, and the secret is what claimWindow recognizes the holder by.
   */
  function loadSessions() {
    var parsed = null;
    try {
      parsed = JSON.parse(fs.readFileSync(stateDir.windowsPath(dir), "utf8"));
    } catch (err) {
      // No file, or an unreadable one. Either way there is nothing to restore,
      // and an empty table is the state this helper would have had anyway.
      return sessions;
    }
    var table = parsed && parsed.sessions;
    if (!table || typeof table !== "object") return sessions;
    var at = clock();
    var restored = 0;
    var dropped = 0;
    Object.keys(table).forEach(function (id) {
      var holder = table[id];
      if (!holder || typeof holder.session_secret !== "string" || !holder.session_secret) return;
      if (typeof holder.last_seen !== "number") return;
      if (!protocol.isSafeId(id)) return;
      if (at - holder.last_seen > staleAfterFor(holder)) {
        dropped += 1;
        return;
      }
      sessions[id] = {
        window_id: typeof holder.window_id === "string" ? holder.window_id : "unknown",
        session_secret: holder.session_secret,
        since: holder.since || new Date(holder.last_seen).toISOString(),
        since_ms: typeof holder.since_ms === "number" ? holder.since_ms : holder.last_seen,
        last_seen: holder.last_seen,
        quiet: holder.quiet === true,
        deposed_secret: typeof holder.deposed_secret === "string" ? holder.deposed_secret : null,
        // Only a table that says so: a holder from an older table is proven.
        unconfirmed: holder.unconfirmed === true,
        claim_nonce: typeof holder.claim_nonce === "string" ? holder.claim_nonce : null
      };
      restored += 1;
    });
    if (restored || dropped) {
      log.helperLog(
        "window sessions restored: " + restored + " still live, " + dropped + " already past their staleness window"
      );
    }
    return sessions;
  }

  /**
   * Every review whose page said something within `withinMs`.
   *
   * This is the question a command asks before it replaces the helper: is
   * somebody reviewing on it right now.
   */
  function liveHolders(withinMs) {
    var window = typeof withinMs === "number" ? withinMs : LIVE_WINDOW_MS;
    var at = clock();
    return Object.keys(sessions)
      .filter(function (id) {
        return at - sessions[id].last_seen <= window;
      })
      .map(function (id) {
        return {
          review: id,
          window_id: sessions[id].window_id,
          since: sessions[id].since,
          quiet_ms: at - sessions[id].last_seen
        };
      })
      .sort(function (a, b) {
        return a.quiet_ms - b.quiet_ms;
      });
  }

  /**
   * Every review a browser window has open right now, by the helper's own rule:
   * a holder that is not stale by its OWN claim window. That is 30 seconds for
   * a focused page and 390 for an unfocused one on the slow beat, so an
   * unfocused tab counts for as long as the helper still holds its review. A
   * window that said goodbye has no holder and does not count.
   *
   * The helper's self-stop (self_stop.js) asks this. Not liveHolders: that answers
   * "is somebody reviewing right now" with one fixed window, which is shorter
   * than a hidden tab's beat.
   *
   * @returns {string[]} review ids
   */
  function openWindowReviews() {
    return Object.keys(sessions).filter(function (id) {
      return !holderIsStale(sessions[id]);
    });
  }

  function heldForPhrase(holder) {
    var startedAt = typeof holder.since_ms === "number" ? holder.since_ms : holder.since;
    return elapsed.elapsedPhrase(startedAt, { now: clock() });
  }

  function holderIsStale(holder) {
    return clock() - holder.last_seen > staleAfterFor(holder);
  }

  /**
   * Claim, or keep, the one session on a review.
   *
   * Identity as the CURRENT holder is possession of the session secret, never
   * the window id: a request whose secret matches the holder's is the holder's
   * heartbeat, whatever id it carries. A window with a valid review token but no
   * matching secret is either a refused second window (holder alive) or a
   * takeover (holder stale, or takeover:true asked explicitly).
   *
   * @param {string} reviewId
   * @param {{window_id: string, session_secret?: string, takeover?: boolean, quiet?: boolean,
   *          claim_nonce?: string}} request
   * @returns {{granted: boolean, since: string, heartbeat_seconds: number,
   *            reason: string|null, took_over: boolean, session_secret?: string}}
   *   The `session_secret` is present on a grant only, and is the holder's to
   *   keep. A refusal discloses neither the holder's window id nor its secret.
   */
  function claimWindow(reviewId, request) {
    var req = request || {};
    var windowId = req.window_id;
    if (typeof windowId !== "string" || !windowId) {
      throw new Error("claimWindow: window_id is required");
    }
    var holder = sessions[reviewId] || null;
    var at = clock();
    // Only ever a boolean. The page says whether nobody is looking; how long
    // that buys is the helper's number (QUIET_STALE_AFTER_MS).
    var quiet = req.quiet === true;
    var claimNonce = typeof req.claim_nonce === "string" && req.claim_nonce.length <= 128 ? req.claim_nonce : null;

    if (holder && secretsMatch(holder.session_secret, req.session_secret)) {
      // The holder proving it is still there, with the secret only it was given.
      // This is the heartbeat, and it is the ONLY thing recognized as the holder.
      holder.last_seen = at;
      holder.window_id = windowId;
      holder.quiet = quiet;
      // The secret came back, so the grant that carried it arrived.
      holder.unconfirmed = false;
      holder.claim_nonce = null;
      saveSessions();
      return granted(holder, false, null);
    }

    if (holder && holder.unconfirmed === true && !holderIsStale(holder) && secretsMatch(holder.claim_nonce, claimNonce)) {
      // THE GRANT THAT NEVER ARRIVED. This page was granted the review and has
      // never come back with the secret, and here it is asking again without
      // one. That is what a page does when it gave up waiting on the grant: a
      // stalled helper answers late, after the page's request timed out, and
      // the page asks again with nothing. Refusing it here told the reviewer
      // their review was open in another window, and the other window was
      // their own page (2026-12-19). It is given the same grant instead.
      //
      // WHAT PROVES IT IS THE SAME PAGE is claim_nonce: a random tag the page
      // makes when it loads, keeps only in its own memory, and sends on every
      // claim. Not the window id, which the cross-tab lock writes to
      // localStorage where any tab of the origin can read it (finding 3).
      // Once the secret comes back the tag is forgotten, so a proven holder is
      // never handed out again on anything but its secret. last_seen is left
      // alone: asking again does not keep alive a grant nobody has received.
      return granted(holder, false, null);
    }

    if (!holder && wasJustReleased(reviewId, req.session_secret)) {
      // A request that was already on the wire when the goodbye went out, or the
      // page that replaced the one which sent it. Same session, same secret: it
      // is seated again as the holder rather than handed a new secret that only
      // a dying document would ever read (see `released`).
      sessions[reviewId] = {
        window_id: windowId,
        session_secret: req.session_secret,
        since: new Date(at).toISOString(),
        since_ms: at,
        last_seen: at,
        quiet: quiet,
        deposed_secret: null,
        // It presented the secret, so it has it.
        unconfirmed: false,
        claim_nonce: null
      };
      saveSessions();
      return granted(sessions[reviewId], false, null);
    }

    var wantsTakeover = req.takeover === true;

    if (holder && !holderIsStale(holder) && !wantsTakeover) {
      // A window that is not the holder and did not ask to take over, while the
      // holder is alive. Refused, and the refusal names NOTHING about the holder:
      // no window id (which a rival used to replay as a heartbeat) and no secret.
      // WAS THIS WINDOW DEPOSED ON PURPOSE? A window whose secret is the one the
      // current holder took the review from ran into somebody pressing "Review
      // here instead", and that is a decision a person made rather than an
      // ambiguous refusal. The page acts on it at once; every other refusal it
      // waits out, because a refusal that arrives during a helper swap looks
      // exactly the same from the page and used to close the comment boxes the
      // reviewer had open.
      var deposed = !!holder.deposed_secret && secretsMatch(holder.deposed_secret, req.session_secret);
      var reason = deposed
        ? "another window took this review with Review here instead " + heldForPhrase(holder) + " ago."
        : "this review is already open in another window, which has been holding it " +
          heldForPhrase(holder) +
          ". Close that window, or wait " +
          waitPhrase(staleAfterFor(holder)) +
          " after it stops responding and this one takes over.";
      log.helperLog(
        "review " + reviewId + ": refused window " + windowId +
          (deposed ? " (it was deposed by an explicit Review-here-instead)" : " (holder still alive)")
      );
      return {
        granted: false,
        since: holder.since,
        heartbeat_seconds: HEARTBEAT_SECONDS,
        quiet_heartbeat_seconds: QUIET_HEARTBEAT_SECONDS,
        reason: reason,
        deposed: deposed,
        took_over: false
      };
    }

    // Granted: either there was no holder, the holder went stale, or a token-
    // bearing window explicitly took over. A fresh secret is minted every time,
    // so a deposed holder's old secret can never re-assert possession.
    var tookOver = !!holder;
    if (tookOver) {
      log.helperLog(
        "review " +
          reviewId +
          ": window " +
          windowId +
          (holderIsStale(holder)
            ? " took over from a holder whose heartbeat had been quiet for more than " +
              waitPhrase(staleAfterFor(holder))
            : " took over on an explicit Review-here-instead")
      );
    }
    sessions[reviewId] = {
      window_id: windowId,
      session_secret: mintSessionSecret(),
      since: new Date().toISOString(),
      // The same instant on the injectable clock, which is what the refusal
      // measures elapsed time against. `since` is the wire field and stays ISO.
      since_ms: at,
      last_seen: at,
      quiet: quiet,
      // Only an EXPLICIT takeover records this. A holder that simply went quiet
      // was not deposed by anyone, and its page, if it comes back, should be
      // told the ordinary ambiguous refusal and given time to sort itself out.
      deposed_secret: tookOver && wantsTakeover && !holderIsStale(holder) ? holder.session_secret : null,
      // A fresh secret nobody has shown back yet, and the tag of the page it
      // went to. See the branch for the grant that never arrived.
      unconfirmed: true,
      claim_nonce: claimNonce
    };
    saveSessions();
    return granted(sessions[reviewId], tookOver, null);
  }

  /**
   * The holder saying goodbye, so the next window does not have to wait it out.
   *
   * Until this existed a window only ever lost the review by GOING QUIET, and
   * the helper waited STALE_AFTER_MS before believing it. A reload is a new
   * window asking for a review the outgoing one still appears to hold, so it was
   * refused, and it retried until the clock ran out. The reviewer, who had one
   * tab open, was told their review was open in another window for half a minute
   * every time a page they were reviewing rebuilt underneath them (Ken, live,
   * 2026-08-25).
   *
   * THE SECRET IS THE PROOF, exactly as it is for the heartbeat. Without it this
   * is an eviction primitive: any window that could name a review could throw
   * the real holder out of it, which is the outcome D5 exists to prevent. A
   * release with a wrong secret, or for a review nobody holds, changes nothing
   * and says so.
   *
   * @returns {{released: boolean}} whether this call ended a holder's session
   */
  function releaseWindow(reviewId, request) {
    var req = request || {};
    var holder = sessions[reviewId] || null;
    if (!holder) return { released: false };
    if (!secretsMatch(holder.session_secret, req.session_secret)) return { released: false };
    delete sessions[reviewId];
    // Remembered for a moment, so anything this window already had on the wire,
    // and the page replacing it in the same tab, are still recognized as this
    // session rather than read as a stranger (see `released`).
    released[reviewId] = { secret: holder.session_secret, at: clock() };
    saveSessions();
    log.helperLog("review " + reviewId + ": window " + holder.window_id + " released it on the way out");
    return { released: true };
  }

  function granted(holder, tookOver, reason) {
    return {
      granted: true,
      since: holder.since,
      heartbeat_seconds: HEARTBEAT_SECONDS,
      quiet_heartbeat_seconds: QUIET_HEARTBEAT_SECONDS,
      reason: reason,
      took_over: !!tookOver,
      // The holder's own secret, handed back to the holder only. The heartbeat
      // carries it; a refusal never sees it.
      session_secret: holder.session_secret
    };
  }

  /** Who holds a review right now, or null. Read-only; changes nothing. */
  function holderOf(reviewId) {
    var holder = sessions[reviewId];
    if (!holder) return null;
    return {
      window_id: holder.window_id,
      since: holder.since,
      stale: holderIsStale(holder),
      // The page said it has no focus (the slow beat). The menu bar shows an
      // open document as focused or not from this.
      quiet: holder.quiet === true
    };
  }

  /** The reviewer closed the review. Nothing is truncated; the log is archived. */
  /**
   * Retire a review on purpose (`lahe review retire`): archive it, as End
   * review does, and mark it retired, so it answers on no page, fails the
   * Origin check and takes no events. The caller checked the owner.
   */
  function retire(reviewId, at) {
    var review = get(reviewId);
    if (!review) throw new Error("retire: no review named " + JSON.stringify(reviewId));
    if (typeof review.retired_at === "string") return review;
    endReview(reviewId);
    review.retired_at = typeof at === "string" ? at : new Date(clock()).toISOString();
    persist(review);
    log.helperLog("review " + reviewId + " retired");
    if (lastReadyDetails) writeReadyFile(lastReadyDetails);
    return review;
  }

  function isRetired(reviewId) {
    var review = get(reviewId);
    return !!review && typeof review.retired_at === "string";
  }

  function endReview(reviewId) {
    var review = get(reviewId);
    if (!review) throw new Error("endReview: no review named " + JSON.stringify(reviewId));
    var endedAt = new Date().toISOString();
    log.append(reviewId, [
      protocol.newEvent({
        event: protocol.EVENT.REVIEW_ARCHIVED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: reviewId,
        ts: endedAt
      })
    ]);
    delete sessions[reviewId];
    // The goodbye grace goes with it: the review is over, so there is no session
    // left for a late request to be seated back into.
    delete released[reviewId];
    saveSessions();
    log.helperLog("review " + reviewId + " archived");
    return { ended_at: endedAt };
  }

  return {
    HEARTBEAT_SECONDS: HEARTBEAT_SECONDS,
    STALE_AFTER_MS: STALE_AFTER_MS,
    QUIET_HEARTBEAT_SECONDS: QUIET_HEARTBEAT_SECONDS,
    QUIET_STALE_AFTER_MS: QUIET_STALE_AFTER_MS,
    LIVE_WINDOW_MS: LIVE_WINDOW_MS,
    RESCAN_INTERVAL_MS: RESCAN_INTERVAL_MS,
    RESCAN_TRACKED_MAX: RESCAN_TRACKED_MAX,
    loadFromDisk: loadFromDisk,
    loading: loading,
    create: create,
    adopt: adopt,
    get: get,
    ensureKnown: ensureKnown,
    list: list,
    registerOrigin: registerOrigin,
    removeOrigin: removeOrigin,
    recordPaths: recordPaths,
    settleFirstSource: settleFirstSource,
    isolate: isolate,
    isNotes: isNotes,
    stampServed: stampServed,
    retire: retire,
    isRetired: isRetired,
    stampServedByHelper: stampServedByHelper,
    touch: touch,
    lastSeenAt: lastSeenAt,
    targetMtime: targetMtime,
    pageIsBehind: pageIsBehind,
    sourcePath: sourcePath,
    lastHealAt: lastHealAt,
    configOf: configOf,
    originHeld: originHeld,
    writeReadyFile: writeReadyFile,
    claimWindow: claimWindow,
    releaseWindow: releaseWindow,
    holderOf: holderOf,
    loadSessions: loadSessions,
    saveSessions: saveSessions,
    liveHolders: liveHolders,
    openWindowReviews: openWindowReviews,
    endReview: endReview
  };
}

/**
 * Which reviews on this machine have a page that spoke recently, read straight
 * off the state directory.
 *
 * WHY A FILE AND NOT A ROUTE. The command that asks this is deciding whether to
 * replace the shared helper, and it asks BEFORE it has any review's token: the
 * only route it could use is /health, which is unauthenticated, and putting
 * review ids on an unauthenticated route hands every page on the machine a list
 * of the reviews open on it. The state directory is owner-only, so reading the
 * table there is already the permission check, and it answers even while the
 * helper is mid-restart and answering nothing.
 *
 * @param {string} dir the resolved state directory
 * @param {number} [withinMs] how recent counts as live. Default LIVE_WINDOW_MS
 * @param {number} [nowMs] injectable clock, for tests
 * @returns {Array<{review: string, quiet_ms: number}>} newest first, or []
 */
function readLiveHolders(dir, withinMs, nowMs) {
  var window = typeof withinMs === "number" ? withinMs : LIVE_WINDOW_MS;
  var at = typeof nowMs === "number" ? nowMs : Date.now();
  var parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(stateDir.windowsPath(dir), "utf8"));
  } catch (err) {
    // No table at all is the answer "nobody that this machine knows of", which
    // is also what a helper older than this code leaves behind.
    return [];
  }
  var table = parsed && parsed.sessions;
  if (!table || typeof table !== "object") return [];
  return Object.keys(table)
    .filter(function (id) {
      var holder = table[id];
      return !!holder && typeof holder.last_seen === "number" && at - holder.last_seen <= window;
    })
    .map(function (id) {
      return { review: id, quiet_ms: at - table[id].last_seen };
    })
    .sort(function (a, b) {
      return a.quiet_ms - b.quiet_ms;
    });
}

/**
 * The sentence a command prints when it decided not to replace the helper.
 *
 * One spelling, because `lahe review`, `lahe add` and `lahe session` all reach
 * the same fork and the person reading the output should not have to work out
 * whether three differently worded paragraphs mean the same thing.
 *
 * @param {Array<{review: string, quiet_ms: number}>} holders from readLiveHolders
 * @param {{forced?: boolean}} [options] forced is `lahe serve --restart`, which
 *   replaces the helper anyway and so says what it is about to interrupt
 * @returns {string}
 */
function liveReviewerSentence(holders, options) {
  var list = holders || [];
  if (list.length === 0) return "";
  var first = list[0];
  var seconds = Math.max(0, Math.round(first.quiet_ms / 1000));
  var who =
    "A reviewer has a page open on this helper (review " + first.review + ", last seen " + seconds + "s ago)" +
    (list.length > 1 ? ", and " + (list.length - 1) + " more" : "") + ".";
  if (options && options.forced) {
    return who + " Replacing the helper anyway, because --restart was asked for; their page reconnects on its own.";
  }
  return (
    who +
    " Leaving the running helper in place; it is older than the code on disk." +
    " Restart it when they are done: lahe serve --restart"
  );
}

module.exports = {
  TOKEN_BYTES: TOKEN_BYTES,
  HEARTBEAT_SECONDS: HEARTBEAT_SECONDS,
  STALE_AFTER_MS: STALE_AFTER_MS,
  QUIET_HEARTBEAT_SECONDS: QUIET_HEARTBEAT_SECONDS,
  QUIET_STALE_AFTER_MS: QUIET_STALE_AFTER_MS,
  LIVE_WINDOW_MS: LIVE_WINDOW_MS,
  RESCAN_INTERVAL_MS: RESCAN_INTERVAL_MS,
  RESCAN_TRACKED_MAX: RESCAN_TRACKED_MAX,
  readLiveHolders: readLiveHolders,
  liveReviewerSentence: liveReviewerSentence,
  mintToken: mintToken,
  mintReviewId: mintReviewId,
  createReviews: createReviews
};
