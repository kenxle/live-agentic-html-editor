/*
 * read-when: Changing how the Library builds its list from files on disk, or when a row is missing or wrong.
 */

// The catalog reader: the Library's list, built from files already on disk.
//
// Owner: LAHE Library 1.1 (docs/features/20260922.02_lahe_library, architecture
// "The list response" and "Failure Modes"). It reads, it never writes: no
// review.json is regenerated here, no log is repaired, nothing is created.
//
// WHERE EACH FIELD COMES FROM
//
//   meta.json         the review's session, target, source and creation time
//   review.json       title, pages, counts, ended_at
//   events.jsonl      its modified time (a review's `last`; when the log ends
//                     in origin events, the newest other event's time, from
//                     the tail only), unless the
//                     log is newer than review.json and small enough to fold
//                     here (REPROJECT_MAX_BYTES), in which case the one review
//                     is projected in memory with the helper's own projection
//   session.json      the session's name
//   monitor.json      who is watching, through agent_sessions.livenessFrom,
//   activity.json     with the recent-command stamp the request queue counts
//   ss_*.json         an old page server's record (retired). Read only to vouch
//                     for a root (catalog_sites.js) and to name a worktree's
//                     main copy; nothing is restarted from it
//   sites.json        the site registry: a row's address, through catalog_sites
//   catalog.json      stars, through catalog_store
//
// Two inputs come from the request queue (Library 1.4) and are passed in, so
// this module never reads catalog-attach.json or catalog-requests.jsonl itself.
// They are always the queue's own (queueInputs below): `attachment(now)` is
// readAttached, with its own `watching`, and `requestFor(reviewId, now)` the
// latest request on a review, with `by_name` already filled. The helper also
// passes `requestsAt(now)`, the same answers from one read of the queue, so a
// list reads catalog-requests.jsonl once rather than once per row.
//
// ONE CORRUPT FILE DEGRADES ONE ROW. A damaged file is turned into
// `unreadable: true` on the row it belongs to; the rest of the list returns.
//
// WHAT COULD NOT BE READ JUST NOW (no file handles left, say) is neither
// damaged nor missing. It is not kept: what was read before stands, and the
// file is read again at the next ask. A folder that cannot be listed and was
// never listed is an error, never an empty answer.
//
// NEVER IN THE LIST: comment text (the reader takes only titles, paths and
// counts from a projection), review tokens, and absolute paths (a folder is
// shown as `path_hint`, with the home directory written as ~).
//
// Node-only.

"use strict";

var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var record = require("../shared/record.js");
var stateDir = require("./state_dir.js");
var agentSessions = require("./agent_sessions.js");
var staticServers = require("./static_servers.js");
var catalogSites = require("./catalog_sites.js");
var projection = require("./projection.js");
var catalogStore = require("./catalog_store.js");
var reviewFiles = require("./review_files.js");
var scriptLine = require("../shared/script_line.js");
var foundFile = require("../server/store/found-file.ts");

var CATALOG = protocol.CATALOG;
var PRESENCE = protocol.AGENT_LIVENESS.PRESENCE;
var FOLD_CUTOFF_MS = Date.parse(CATALOG.FOLD_CUTOFF);
var LEGACY = agentSessions.LEGACY_ID;
var HEARTBEAT = protocol.MONITOR.HEARTBEAT_FIELD;

// What counts as "a page" for folding and for a worktree candidate: the
// extensions `lahe add` serves as a static page, plus the Markdown sources
// `lahe review` renders.
var PAGE_EXTENSIONS = [".html", ".htm", ".md", ".markdown"];
var SINGLE_PAGE_EXTENSIONS = [".html", ".htm"];

// A legacy document larger than this is not read for its script line.
var SCRIPT_LINE_SCAN_MAX_BYTES = 8 * 1024 * 1024;

// A quote, a backslash or a control character in a candidate path: never
// offered. The path is page-derived, and an agent hands it on.
// eslint-disable-next-line no-control-regex
var UNSAFE_PATH_CHARS = /['"`\\\u0000-\u001f\u007f-\u009f]/;

// <repo>/.claude/worktrees/<name>/<rest>
var WORKTREE = /^(.*)\/\.claude\/worktrees\/[^/]+(?:\/(.*))?$/;
// The project label for files under ~/.claude (skills, agent settings).
var CLAUDE_CONFIG_PROJECT = "claude config";

// A list looks at every review on the machine. It stops and lets the helper
// answer others after this much work: a build is a review read and placed, a
// check is a kept one whose files did not move.
var SLICE_UNITS = 200;
var BUILD_UNITS = 10;
var ROWS_PER_SLICE = 200;
// Which repository a folder is in, asked again after this long.
var PROJECT_KEEP_MS = 60 * 1000;

function nextTurn() {
  return new Promise(function (resolve) { setImmediate(resolve); });
}

function toMs(now) {
  if (typeof now === "number") return now;
  if (typeof now === "string") return Date.parse(now);
  return Date.now();
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function statOrNull(file) {
  try {
    return fs.statSync(file);
  } catch (err) {
    return null;
  }
}

function exists(file) {
  return typeof file === "string" && !!file && statOrNull(file) !== null;
}

function hasHiddenSegment(rel) {
  return rel.split(/[\\/]/).some(function (segment) {
    return segment.length > 0 && segment.charAt(0) === ".";
  });
}

/**
 * @param {{dir: string, home?: string, readFile?: function, pidAlive?: function,
 *          pages?: object, attachment?: function, requestFor?: function,
 *          requestsAt?: function}} options
 *   `readFile` defaults to fs.readFileSync; tests pass a counting one.
 *   `pages` is catalog_sites.createCatalogSites over the helper's registry. A
 *   row is openable when Lahe can serve its document and something a page
 *   cannot write vouches for its root, and it shows the address its site
 *   already has. The default is a read-only registry with no port, which is
 *   what the CLI's own readers (the drain, `lahe session name`) need: kinds
 *   and paths, no addresses.
 */
function createReader(options) {
  var opts = options || {};
  if (!opts.dir) throw new Error("catalog_reader.createReader: dir is required");
  var dir = opts.dir;
  var home = typeof opts.home === "string" && opts.home ? path.resolve(opts.home) : os.homedir();
  var readFile = typeof opts.readFile === "function" ? opts.readFile : fs.readFileSync;
  var pidAlive = typeof opts.pidAlive === "function" ? opts.pidAlive : agentSessions.pidAlive;
  var siteTools = opts.pages || catalogSites.readOnly(dir);
  var attachment = typeof opts.attachment === "function" ? opts.attachment : function () { return null; };
  var requestFor = typeof opts.requestFor === "function" ? opts.requestFor : function () { return null; };
  // `requestsAt(now)` returns a `(reviewId) => request` lookup built from one
  // read of the queue. When given, list uses it once per call instead of
  // calling requestFor once per row.
  var requestsAt = typeof opts.requestsAt === "function" ? opts.requestsAt : null;
  var store = catalogStore.createCatalogStore({ dir: dir, readFile: readFile });

  // ---------------------------------------------------------------------------
  // Reading files, cached per file on modified time, size and inode
  // ---------------------------------------------------------------------------

  var fileCache = Object.create(null);
  // How many reads failed in a way that may not fail next time. Whatever was
  // being built when this moved is not kept.
  var misses = 0;

  function missed(held) {
    misses += 1;
    return held;
  }

  /**
   * Every file read here is in the state folder, where a symlink is never
   * followed (state_dir.resolveWithin). So the one stat a read costs is an
   * lstat, and a symlink found there, even one swapped in after the path was
   * checked, reads as unreadable rather than being followed.
   *
   * @returns {{state: "missing"} | {state: "bad"} | {state: "unreadable"} |
   *           {state: "ok", value: *, stat: fs.Stats}} `unreadable` only when
   *   the file was never read: after a good read, a failed one answers that.
   */
  function cached(file, parse) {
    var stat;
    var hit = fileCache[file];
    try {
      stat = fs.lstatSync(file);
    } catch (err) {
      if (!foundFile.isMissing(err)) return missed(hit ? hit.result : { state: "unreadable" });
      stat = null;
    }
    if (!stat) {
      delete fileCache[file];
      return { state: "missing" };
    }
    if (stat.isSymbolicLink()) {
      delete fileCache[file];
      return { state: "bad" };
    }
    // The inode too: an atomic rewrite of the same size in the same
    // millisecond changes nothing else.
    var key = stat.mtimeMs + ":" + stat.size + ":" + stat.ino;
    if (hit && hit.key === key) return hit.result;
    var text;
    var result = null;
    try {
      text = readFile(file, "utf8");
    } catch (err) {
      // A folder in the file's place is damage, and stays one.
      if (err.code !== "EISDIR") return missed(hit ? hit.result : { state: "unreadable" });
      result = { state: "bad", stat: stat };
    }
    if (!result) {
      try {
        result = { state: "ok", value: parse(text), stat: stat };
      } catch (err) {
        result = { state: "bad", stat: stat };
      }
    }
    fileCache[file] = { key: key, result: result };
    return result;
  }

  function cachedJson(file) {
    return cached(file, function (text) {
      var value = JSON.parse(text);
      if (!value || typeof value !== "object") throw new Error("not an object");
      return value;
    });
  }

  // ---------------------------------------------------------------------------
  // A review's `last`: the newest work event's own time
  // ---------------------------------------------------------------------------

  // `last` is the `ts` of the newest event that is work on the document
  // (CATALOG.NOT_WORK_EVENTS are not: an Open's origin swap, fix round CR5,
  // and a visit). It is never the log's modified time: compaction rewrites a
  // log in place, and every compacted review read "worked on today". The log
  // is read backwards from its end, in chunks, and never folded; the scan
  // stops at REPROJECT_MAX_BYTES and then the caller falls back.
  var TAIL_BYTES = 64 * 1024;
  var tailCache = Object.create(null);

  /** The newest work event's time in ms, or null when none was found. */
  function newestWorkEvent(file, stat) {
    var key = stat.mtimeMs + ":" + stat.size + ":" + stat.ino;
    var hit = tailCache[file];
    if (hit && hit.key === key) return hit.value;
    var value = null;
    var fd = null;
    try {
      fd = fs.openSync(file, "r");
      var end = stat.size;
      var carry = "";
      var scanned = 0;
      while (end > 0 && value === null && scanned < CATALOG.REPROJECT_MAX_BYTES) {
        var length = Math.min(end, TAIL_BYTES);
        var buf = Buffer.alloc(length);
        fs.readSync(fd, buf, 0, length, end - length);
        end -= length;
        scanned += length;
        var lines = (buf.toString("utf8") + carry).split("\n");
        // The first line may be cut; it is carried into the next chunk, and
        // trusted only once the start of the file is reached.
        carry = end > 0 ? lines.shift() : "";
        for (var i = lines.length - 1; i >= 0; i -= 1) {
          if (!lines[i].trim()) continue;
          var event;
          try {
            event = JSON.parse(lines[i]);
          } catch (err) {
            continue;
          }
          if (!event || typeof event !== "object" || typeof event.event !== "string") continue;
          if (CATALOG.NOT_WORK_EVENTS.indexOf(event.event) !== -1) continue;
          var ts = typeof event.ts === "string" ? Date.parse(event.ts) : NaN;
          if (Number.isNaN(ts)) continue;
          value = ts;
          break;
        }
      }
    } catch (err) {
      return missed(hit ? hit.value : null);
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch (err) {
          // nothing to do
        }
      }
    }
    tailCache[file] = { key: key, value: value };
    return value;
  }

  // ---------------------------------------------------------------------------
  // Sessions, heartbeats and servers
  // ---------------------------------------------------------------------------

  // A session's folder and three files, each resolved once per reader:
  // resolving checks every folder on the way for a symlink, and the menu
  // bar's summary asks about every session on every beat.
  var SESSION_FILES = {
    dir: stateDir.agentSessionDir,
    session: stateDir.agentSessionPath,
    monitor: stateDir.monitorPath,
    activity: stateDir.activityPath
  };
  var sessionPaths = Object.create(null);

  function sessionFile(kind, sessionId) {
    var key = kind + ":" + sessionId;
    if (!sessionPaths[key]) sessionPaths[key] = SESSION_FILES[kind](dir, sessionId);
    return sessionPaths[key];
  }

  // session id -> {key, session, monitor, activity}: what its three files
  // said when its folder last moved.
  //
  // ONE STAT A SESSION, NOT THREE. session.json, monitor.json and
  // activity.json are each written by a rename into the session's folder
  // (state_dir.writeAtomic), so a write to any of them moves the folder's
  // modified time. The menu bar asks about every session every beat, and a
  // stat costs far more on a processor woken from idle than a back-to-back
  // benchmark shows. Only when the folder moved are the files read again,
  // each through cached(), whose lstat refuses a symlink. Two writes inside
  // one tick of a coarse folder clock can leave the second unseen until the
  // session's next write: a heartbeat or a command repeats within seconds,
  // and a name or a close is a rare write a later one corrects.
  var sessionSnaps = Object.create(null);
  // Inside one sessionsAt call a session's folder is looked at once, however
  // many questions (its state, its liveness, its name) ask about it.
  var snapPass = null;

  function snapshotOf(sessionId) {
    if (snapPass && snapPass[sessionId]) return snapPass[sessionId];
    var held = lookAtSession(sessionId);
    if (snapPass) snapPass[sessionId] = held;
    return held;
  }

  function lookAtSession(sessionId) {
    var folder;
    var stat;
    try {
      folder = sessionFile("dir", sessionId);
      stat = fs.lstatSync(folder);
    } catch (err) {
      stat = null;
    }
    var key = stat && stat.isDirectory() ? stat.mtimeMs + ":" + stat.size + ":" + stat.ino : "-";
    var held = sessionSnaps[sessionId];
    if (held && held.key === key && held.settled) return held;
    var lookedMs = Date.now();
    var missesBefore = misses;
    held = {
      key: key,
      // A coarse folder clock can stamp a second write with the time of the
      // look before it, so a folder that moved in the last two seconds is
      // read again next time, whatever its key says.
      settled: !!stat && lookedMs - stat.mtimeMs > 2000,
      session: readSessionFile(sessionId),
      monitor: readSessionJson("monitor", sessionId),
      activity: readSessionJson("activity", sessionId)
    };
    if (misses !== missesBefore) held.settled = false;
    sessionSnaps[sessionId] = held;
    return held;
  }

  function readSessionJson(kind, sessionId) {
    try {
      var got = cachedJson(sessionFile(kind, sessionId));
      return got.state === "ok" ? got.value : null;
    } catch (err) {
      // The path itself could not be checked. A refused link is not a miss.
      return err.code ? missed(null) : null;
    }
  }

  function readSession(sessionId) {
    if (sessionId === LEGACY) return { state: "ok", value: { id: LEGACY, synthetic: true } };
    if (!protocol.isSafeId(sessionId)) return { state: "bad" };
    return snapshotOf(sessionId).session;
  }

  function readSessionFile(sessionId) {
    var got;
    try {
      got = cachedJson(sessionFile("session", sessionId));
    } catch (err) {
      return err.code ? missed({ state: "unreadable" }) : { state: "bad" };
    }
    if (got.state === "ok" && (got.value.schema !== agentSessions.SCHEMA || got.value.id !== sessionId)) {
      return { state: "bad" };
    }
    return got;
  }

  function nameOf(sessionId) {
    var s = readSession(sessionId);
    return s.state === "ok" ? agentSessions.cleanName(s.value.name) : null;
  }

  /** Was the session's name read off a page's title? Then no hand-off carries it. */
  function nameFromPage(sessionId) {
    var s = readSession(sessionId);
    return s.state === "ok" && !!agentSessions.cleanName(s.value.name) && s.value.name_source === agentSessions.NAME_SOURCE_PAGE;
  }

  /**
   * What is known about the agent on this session, read only through
   * livenessFrom with the inputs the request queue uses (fix round CL2), and
   * its `presence` answer (phase 8): `listening` for a heartbeat on this
   * handoff rev, however old, written since the computer started by a process
   * still alive; `working` for a lahe command inside
   * AGENT_LIVENESS.RECENT_COMMAND_MS, else `away`. `lastActive` is the later of the
   * heartbeat and the command; `known` is false when neither was ever written.
   * `beat` is the heartbeat record, stale or not, for its `primary`.
   */
  function presenceOf(sessionId, nowMs) {
    var none = { known: false, presence: PRESENCE.AWAY, lastActive: null, beat: null };
    if (sessionId === LEGACY || !protocol.isSafeId(sessionId)) return none;
    var snap = snapshotOf(sessionId);
    var beat = snap.monitor;
    var activity = snap.activity;
    if (!beat && !activity) return none;
    var s = readSession(sessionId);
    var liveness = agentSessions.livenessFrom({
      session: s.state === "ok" ? s.value : null,
      monitor: beat,
      activity: activity,
      listening: null,
      nowMs: nowMs,
      pidAlive: pidAlive,
      bootedAtMs: nowMs - os.uptime() * 1000
    });
    var times = [liveness[protocol.AGENT_LIVENESS.FIELD.MONITOR_AT], liveness[protocol.AGENT_LIVENESS.FIELD.ACTIVITY_AT]]
      .filter(function (t) { return typeof t === "string" && !Number.isNaN(Date.parse(t)); })
      .sort(function (a, b) { return Date.parse(b) - Date.parse(a); });
    return {
      known: true,
      presence: liveness[protocol.AGENT_LIVENESS.FIELD.PRESENCE],
      lastActive: times.length ? new Date(Date.parse(times[0])).toISOString() : null,
      beat: beat
    };
  }

  function laterOf(a, b) {
    if (!a) return b;
    if (!b) return a;
    return Date.parse(a) >= Date.parse(b) ? a : b;
  }

  /**
   * The session's agent: {session, name, state, last_active} or null for no
   * agent ever seen. `state` is a PRESENCE value. The list splits it into
   * `watching` (listening or working: Open asks before a hand-over) and
   * `away` (last active, neither).
   */
  function agentOf(sessionId, nowMs) {
    var m = presenceOf(sessionId, nowMs);
    if (!m.known) return null;
    var primary = m.beat ? m.beat[HEARTBEAT.PRIMARY] : null;
    var who = typeof primary === "string" && protocol.isSafeId(primary) ? primary : sessionId;
    var out = function (presence, lastActive) {
      return { session: who, name: nameOf(who), state: presence, last_active: lastActive };
    };
    if (m.presence !== PRESENCE.AWAY) return out(m.presence, m.lastActive);
    // WATCHED THROUGH ANOTHER SESSION'S MONITOR (story walk). An agent that
    // took this session over watches it from its own multi-session monitor,
    // and that monitor exits to work a batch. Right after the agent answers,
    // this session's heartbeat is stale, but the agent named as `primary` may
    // be listening or working on its own session: it is still the one on
    // this session. Only for a heartbeat on this session's current handoff
    // rev, so a takeover since does not count.
    if (who === sessionId || !m.beat) return out(PRESENCE.AWAY, m.lastActive);
    var own = readSession(sessionId);
    var rev = own.state === "ok" ? agentSessions.handoffRev(own.value) : 0;
    if (m.beat[HEARTBEAT.HANDOFF_REV] !== rev) return out(PRESENCE.AWAY, m.lastActive);
    var p = presenceOf(who, nowMs);
    if (p.presence !== PRESENCE.AWAY) return out(p.presence, p.lastActive);
    return out(PRESENCE.AWAY, laterOf(m.lastActive, p.lastActive));
  }

  /** Listening or working: the agent Open asks about before a hand-over. */
  function watchingOf(sessionId, nowMs) {
    var a = agentOf(sessionId, nowMs);
    return a && a.state !== PRESENCE.AWAY ? a : null;
  }

  /** Seen before, but neither listening nor working now. */
  function awayOf(sessionId, nowMs) {
    var a = agentOf(sessionId, nowMs);
    return a && a.state === PRESENCE.AWAY ? { session: a.session, name: a.name, last_active: a.last_active } : null;
  }

  /**
   * A session's server records, read one by one so a corrupt record degrades
   * the rows it might have served rather than the whole session. The shape
   * check is static_servers.list's.
   */
  function serversOf(sessionId) {
    var found = readServersOf(sessionId);
    var before = serversHeld[sessionId];
    if (!found) return before || { records: [], bad: false };
    // The same object while no record moved, so a kept review can tell.
    if (before && before.bad === found.bad && before.records.length === found.records.length &&
        before.records.every(function (meta, i) { return meta === found.records[i]; })) return before;
    serversHeld[sessionId] = found;
    return found;
  }

  var serversHeld = Object.create(null);

  function readServersOf(sessionId) {
    var out = { records: [], bad: false };
    if (sessionId === LEGACY || !protocol.isSafeId(sessionId)) return out;
    var root;
    try {
      root = stateDir.staticServersRoot(dir, sessionId);
    } catch (err) {
      out.bad = true;
      return out;
    }
    var names;
    try {
      names = fs.readdirSync(root);
    } catch (err) {
      return foundFile.isMissing(err) ? out : missed(null);
    }
    names
      .filter(function (name) { return /^ss_[A-Za-z0-9_-]+\.json$/.test(name); })
      .sort()
      .forEach(function (name) {
        var got = cachedJson(path.join(root, name));
        if (got.state === "unreadable") return;
        var meta = got.state === "ok" ? got.value : null;
        if (
          !meta || meta.schema !== staticServers.SCHEMA || meta.session_id !== sessionId ||
          !protocol.isSafeId(meta.id) || typeof meta.root !== "string"
        ) {
          out.bad = true;
          return;
        }
        out.records.push(meta);
      });
    return out;
  }

  /** The record that would serve this file: a running one first, then the newest. */
  function coveringRecord(records, file) {
    var best = null;
    var spellings = staticServers.spellingsOf(file);
    records.forEach(function (meta) {
      var urlPath = staticServers.coveragePath(meta, spellings);
      if (urlPath === null) return;
      var candidate = { meta: meta, urlPath: urlPath };
      if (!best) best = candidate;
      else if (!!best.meta.stopped_at !== !!meta.stopped_at) {
        if (!meta.stopped_at) best = candidate;
      } else if (String(meta.started_at || "") > String(best.meta.started_at || "")) {
        best = candidate;
      }
    });
    return best;
  }

  /**
   * A page's recorded URL path as a file in `folder`, or null. The path is
   * page-derived, so it must be plain: rooted, no dot or hidden segment, no
   * backslash or control character, and an existing .html or .htm file under
   * the folder by real path.
   */
  function pageFileIn(folder, urlPath) {
    if (typeof urlPath !== "string" || urlPath.charAt(0) !== "/" || /[\\\u0000-\u001f\u007f]/.test(urlPath)) return null;
    var segments = [];
    var raw = urlPath.split("?")[0].split("#")[0].split("/").filter(function (seg) { return seg.length > 0; });
    for (var i = 0; i < raw.length; i += 1) {
      var seg;
      try {
        seg = decodeURIComponent(raw[i]);
      } catch (err) {
        return null;
      }
      if (!seg || seg.charAt(0) === "." || /[\/\\\u0000-\u001f\u007f]/.test(seg)) return null;
      segments.push(seg);
    }
    if (!segments.length) return null;
    if (SINGLE_PAGE_EXTENSIONS.indexOf(path.extname(segments[segments.length - 1]).toLowerCase()) === -1) return null;
    var file = path.join.apply(path, [folder].concat(segments));
    try {
      var realFolder = fs.realpathSync(folder);
      var realFile = fs.realpathSync(file);
      if (realFile.indexOf(realFolder + path.sep) !== 0) return null;
      if (!fs.statSync(realFile).isFile()) return null;
    } catch (err) {
      return null;
    }
    return file;
  }

  // ---------------------------------------------------------------------------
  // Projects and the worktree candidate
  // ---------------------------------------------------------------------------

  function repoNameAt(dirPath) {
    var marker = path.join(dirPath, ".git");
    var stat;
    try {
      stat = fs.lstatSync(marker);
    } catch (err) {
      return null;
    }
    if (stat.isDirectory()) return path.basename(dirPath);
    if (stat.isFile()) {
      // A worktree's .git file: "gitdir: <repo>/.git/worktrees/<name>".
      try {
        var text = String(readFile(marker, "utf8"));
        var m = /^gitdir:\s*(.+?)\s*$/m.exec(text);
        if (m) {
          var owned = /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(m[1]);
          if (owned) return path.basename(owned[1]);
        }
      } catch (err) {
        // fall through to the folder's own name
      }
      return path.basename(dirPath);
    }
    return null;
  }

  /** The git project a document belongs to, or null. A worktree's is its owner's. */
  /**
   * The project a document belongs to: {name, root}, or null. One rule for the
   * label and for the path line. `root` is the folder the row's path is shown
   * from: the repository, the worktree itself for a worktree, or ~/.claude.
   */
  var projects = new Map();
  var folderProjects = new Map();
  var projectsAt = 0;

  function projectRootOf(docPath) {
    if (typeof docPath !== "string" || !docPath) return null;
    if (!projects.has(docPath)) projects.set(docPath, lookUpProject(docPath));
    return projects.get(docPath);
  }

  function lookUpProject(docPath) {
    // ~/.claude holds skills and agent settings. It is often a git
    // repository, whose folder name ".claude" is no project name.
    var claudeHome = path.join(home, ".claude");
    if (docPath === claudeHome || docPath.indexOf(claudeHome + path.sep) === 0) return { name: CLAUDE_CONFIG_PROJECT, root: claudeHome };
    // A worktree at <repo>/.claude/worktrees/<name> belongs to <repo>, even
    // when neither it nor the repo has a .git left to read. Its paths are
    // shown from the worktree's own root, which mirrors the repo's.
    var wt = WORKTREE.exec(docPath);
    if (wt && wt[1]) {
      var wtRoot = docPath.slice(0, docPath.length - (wt[2] ? wt[2].length + 1 : 0));
      return { name: repoNameAt(wt[1]) || path.basename(wt[1]), root: wtRoot };
    }
    var current = docPath;
    while (!exists(current)) {
      var up = path.dirname(current);
      if (up === current) return null;
      current = up;
    }
    var stat = statOrNull(current);
    if (stat && !stat.isDirectory()) current = path.dirname(current);
    return projectAbove(current);
  }

  /** The nearest repository at or above a folder, each folder looked at once. */
  function projectAbove(folder) {
    if (folderProjects.has(folder)) return folderProjects.get(folder);
    var name = repoNameAt(folder);
    var parent = path.dirname(folder);
    var found = name ? { name: name, root: folder } : parent === folder ? null : projectAbove(parent);
    folderProjects.set(folder, found);
    return found;
  }

  function projectOf(docPath) {
    var p = projectRootOf(docPath);
    return p ? p.name : null;
  }

  /**
   * The row's path line: from the project root, else the ~ path. Never
   * shortened; the page wraps it at slashes.
   */
  function projectPath(fullPath) {
    if (typeof fullPath !== "string" || !fullPath) return null;
    var p = projectRootOf(fullPath);
    if (p && p.root) {
      var rel = path.relative(p.root, fullPath);
      if (rel && rel.indexOf("..") !== 0 && !path.isAbsolute(rel)) return rel.split(path.sep).join("/");
    }
    return pathHint(fullPath);
  }


  /**
   * The main repository's copy of a document whose worktree copy is gone, or
   * null. Every check must pass: under the repository by real path, no hidden
   * segment, owned by the current user, a page by its REAL path's extension (a
   * symlink `x.md` to a `.json` is not a page), and no quote or control
   * character anywhere in it (the path is page-derived and an agent serves it).
   * The real path is what is returned.
   */
  function worktreeCandidate(docPath) {
    if (typeof docPath !== "string" || !docPath || exists(docPath)) return null;
    var wt = WORKTREE.exec(docPath);
    if (!wt || !wt[2]) return null;
    var repo = wt[1];
    var rest = wt[2];
    if (hasHiddenSegment(rest)) return null;
    var candidate = path.join(repo, rest);
    if (UNSAFE_PATH_CHARS.test(candidate)) return null;
    var realRepo;
    var realCandidate;
    try {
      realRepo = fs.realpathSync(repo);
      realCandidate = fs.realpathSync(candidate);
    } catch (err) {
      return null;
    }
    if (realCandidate.indexOf(realRepo + path.sep) !== 0) return null;
    if (hasHiddenSegment(path.relative(realRepo, realCandidate))) return null;
    if (UNSAFE_PATH_CHARS.test(realCandidate)) return null;
    if (PAGE_EXTENSIONS.indexOf(path.extname(realCandidate).toLowerCase()) === -1) return null;
    var stat = statOrNull(realCandidate);
    if (!stat || !stat.isFile()) return null;
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) return null;
    return realCandidate;
  }

  /**
   * Does `file` carry this review's own script line? The one proof a legacy
   * review's recorded path is really its document: meta.json's paths are page
   * text, but a page cannot write a file. Null when it does not.
   */
  function ownScriptLineFile(file, reviewId) {
    if (typeof file !== "string" || !file) return null;
    var stat = statOrNull(file);
    if (!stat || !stat.isFile() || stat.size > SCRIPT_LINE_SCAN_MAX_BYTES) return null;
    var text;
    try {
      text = String(readFile(file, "utf8"));
    } catch (err) {
      return null;
    }
    var tags = new RegExp(scriptLine.EXISTING_TAG.source, "gi");
    var m;
    while ((m = tags.exec(text)) !== null) {
      if (m[1] === reviewId) return file;
    }
    return null;
  }

  function pathHint(folderPath) {
    if (typeof folderPath !== "string" || !folderPath) return null;
    if (folderPath === home) return "~";
    if (folderPath.indexOf(home + path.sep) === 0) return "~" + folderPath.slice(home.length);
    return folderPath;
  }

  // ---------------------------------------------------------------------------
  // One review
  // ---------------------------------------------------------------------------

  function parseEvents(text) {
    var events = [];
    String(text).split("\n").forEach(function (line) {
      if (!line.trim()) return;
      try {
        var event = JSON.parse(line);
        if (event && typeof event === "object") events.push(event);
      } catch (err) {
        // A torn last line, or a stray one: skipped, as the helper's reader does.
      }
    });
    return events;
  }

  // ---------------------------------------------------------------------------
  // Unread replies: the menu bar's "waiting on you"
  // ---------------------------------------------------------------------------
  //
  // review.json cannot answer this: it does not carry a tool round's mark or
  // who closed a card, and the unread rule reads both. So the log is folded
  // with the helper's own projection, and only for a log written since the
  // cutoff (an older log cannot hold a reply after it). The fold is kept per
  // file and continued from where it stopped when the log grows, the way the
  // helper's projector does, so a review being typed in costs its new lines
  // and not its whole log. What leaves here is counts and times, never text.

  var unreadFolds = Object.create(null);

  /** Bytes [from, to) of a file. */
  function readRange(file, from, to) {
    var buf = Buffer.alloc(to - from);
    var fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, buf, 0, buf.length, from);
    } finally {
      fs.closeSync(fd);
    }
    return buf;
  }

  /**
   * The kept fold for one log, brought up to the file. Only whole lines are
   * folded: a line still being written is read on the next call.
   */
  function keptFold(file, stat) {
    var kept = unreadFolds[file];
    if (kept && kept.ino === stat.ino && kept.size === stat.size && kept.mtimeMs === stat.mtimeMs) return kept;
    if (kept && kept.ino === stat.ino && stat.size >= kept.consumed) {
      var tail = readRange(file, kept.consumed, stat.size);
      var cut = tail.lastIndexOf(0x0a) + 1;
      var events = parseEvents(tail.slice(0, cut).toString("utf8"));
      if (projection.continuesFold(kept.fold, events)) {
        projection.foldEvents(kept.fold, events);
        kept.consumed += cut;
        kept.size = stat.size;
        kept.mtimeMs = stat.mtimeMs;
        return kept;
      }
    }
    // From the top: a new file, a rewrite, or a tail that does not continue.
    var whole = fs.readFileSync(file);
    var end = whole.lastIndexOf(0x0a) + 1;
    var fold = projection.foldEvents(projection.createFold(), parseEvents(whole.slice(0, end).toString("utf8")));
    kept = { ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, consumed: end, fold: fold };
    unreadFolds[file] = kept;
    return kept;
  }

  /**
   * One review's unread replies by the shared rule (record.isUnreadReply),
   * counting only replies that arrived at or after `sinceMs`.
   *
   * @param {string} reviewId
   * @param {number} [sinceMs] the cutoff; a reply older than it, or with no
   *   time, is never unread
   * @returns {{count: number, questions: number, newest_at: string|null}}
   */
  function unreadOf(reviewId, sinceMs) {
    var out = { count: 0, questions: 0, newest_at: null };
    var file = filesOf(reviewId)[0];
    var stat = statOrNull(file);
    var cutoff = typeof sinceMs === "number" ? sinceMs : null;
    if (!stat || (cutoff !== null && stat.mtimeMs < cutoff)) return out;
    // The folders are checked for a symlink again before the log is read.
    file = stateDir.eventsPath(dir, reviewId);
    // A log that cannot be read is not a log with nothing unread: the caller
    // hears it, leaves the review out and looks again (summary.partOf).
    var items;
    try {
      items = projection.itemsOf(keptFold(file, stat).fold);
    } catch (err) {
      delete unreadFolds[file];
      throw err;
    }
    var newestMs = null;
    items.forEach(function (item) {
      if (!record.isUnreadReply(item)) return;
      var reply = item[record.FIELD.REPLY];
      var atMs = typeof reply.at === "string" ? Date.parse(reply.at) : NaN;
      if (cutoff !== null && (Number.isNaN(atMs) || atMs < cutoff)) return;
      out.count += 1;
      if (reply.status === record.REPLY_STATUS.QUESTION) out.questions += 1;
      if (!Number.isNaN(atMs) && (newestMs === null || atMs > newestMs)) newestMs = atMs;
    });
    out.newest_at = newestMs === null ? null : iso(newestMs);
    return out;
  }

  /** What a projection says about a review, and nothing else (no comment text). */
  function summaryOf(projected) {
    var title = null;
    var pages = [];
    var waiting = 0;
    // Items an agent may still answer (state ready, answered or not): the
    // only ones a new reply line can change.
    var ready = 0;
    var total = 0;
    (projected.pages || []).forEach(function (page) {
      if (!title && typeof page.title === "string" && page.title.trim()) title = page.title.trim();
      if (!pages.some(function (p) { return p.path === page.path; })) {
        pages.push({ title: typeof page.title === "string" && page.title ? page.title : null, path: page.path, count: (page.items || []).length });
      }
      (page.items || []).forEach(function (item) {
        total += 1;
        if (record.isUnansweredReady(item)) waiting += 1;
        if (item.state === record.STATE.READY) ready += 1;
      });
    });
    var review = projected.review || {};
    return {
      title: title,
      pages: pages,
      waiting: waiting,
      ready: ready,
      total: total,
      ended: !!review.ended_at,
      generated_at: typeof projected.generated_at === "string" ? projected.generated_at : null,
      agent_session_id: typeof review.agent_session_id === "string" ? review.agent_session_id : null
    };
  }

  /**
   * The review's own page leads, and names it (phase 8). A review of a
   * Markdown file that links to a wireframe was named after whichever page
   * got a comment first, so the name and the path line described two
   * different pages. The own page is the one whose file is the review's
   * target; with none, the page with the most comments. With no page title at
   * all, the title comes from the file: the built page's <title>, else the
   * Markdown's first heading. A copy, never the cached summary.
   */
  function withOwnPageFirst(summary, servedPath, sourcePath) {
    var pages = (summary.pages || []).slice();
    var targetName = servedPath ? path.basename(servedPath) : null;
    var ownIndex = -1;
    pages.forEach(function (p, i) {
      if (ownIndex !== -1 || !targetName || typeof p.path !== "string") return;
      var name;
      try {
        name = decodeURIComponent(p.path.split("?")[0].split("/").pop() || "");
      } catch (err) {
        name = p.path.split("/").pop();
      }
      if (name === targetName) ownIndex = i;
    });
    if (ownIndex === -1 && pages.length > 1) {
      var most = 0;
      pages.forEach(function (p, i) {
        if ((p.count || 0) > (pages[most].count || 0)) most = i;
      });
      ownIndex = most;
    }
    if (ownIndex > 0) pages.unshift(pages.splice(ownIndex, 1)[0]);
    var title = pages.length && pages[0].title ? pages[0].title : summary.title;
    if (!title) title = fileTitle(servedPath, sourcePath);
    return Object.assign({}, summary, { pages: pages, title: title || null });
  }

  var titleCache = Object.create(null);

  /** A page's own <title>, else a Markdown file's first "# " heading, or null. */
  function fileTitle(servedPath, sourcePath) {
    var candidates = [];
    if (servedPath && /\.html?$/i.test(servedPath)) candidates.push({ file: servedPath, kind: "html" });
    if (sourcePath && /\.(md|markdown)$/i.test(sourcePath)) candidates.push({ file: sourcePath, kind: "md" });
    if (servedPath && /\.(md|markdown)$/i.test(servedPath)) candidates.push({ file: servedPath, kind: "md" });
    for (var i = 0; i < candidates.length; i += 1) {
      var c = candidates[i];
      var stat = statOrNull(c.file);
      if (!stat || !stat.isFile()) continue;
      var key = c.file + "|" + stat.mtimeMs + "|" + stat.size;
      if (!Object.prototype.hasOwnProperty.call(titleCache, key)) titleCache[key] = readTitle(c.file, c.kind, stat.size);
      if (titleCache[key]) return titleCache[key];
    }
    return null;
  }

  function readTitle(file, kind, size) {
    var text;
    try {
      var length = Math.min(size, TAIL_BYTES);
      var buf = Buffer.alloc(length);
      var fd = fs.openSync(file, "r");
      try {
        fs.readSync(fd, buf, 0, length, 0);
      } finally {
        fs.closeSync(fd);
      }
      text = buf.toString("utf8");
    } catch (err) {
      return null;
    }
    var m = kind === "html" ? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text) : /^#[ \t]+(.+?)[ \t#]*$/m.exec(text);
    if (!m) return null;
    var t = m[1].replace(/\s+/g, " ").trim();
    if (kind === "html") t = t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'");
    return agentSessions.cleanName(t) ? t.slice(0, 200) : null;
  }

  function readReview(reviewId) {
    var info = { id: reviewId, unreadable: false };
    var missesBefore = misses;

    // Resolving one path checks the folders above it for a symlink. The other
    // two are in the same folder, and cached() refuses a symlink there.
    var eventsFile = stateDir.eventsPath(dir, reviewId);
    var metaFile = path.join(path.dirname(eventsFile), stateDir.FILES.meta);
    var reviewFile = path.join(path.dirname(eventsFile), stateDir.FILES.review);
    var meta = null;
    var gotMeta = cachedJson(metaFile);
    if (gotMeta.state === "ok") meta = gotMeta.value;
    // The helper's held copy stands in; it reads no file.
    else if (gotMeta.state === "unreadable") meta = reviewFiles.isHeld(dir) ? reviewFiles.worldOf(dir).held(reviewId) : null;
    else info.unreadable = true;

    var eventsStat = statOrNull(eventsFile);
    var rj = cached(reviewFile, function (text) {
      var value = JSON.parse(text);
      if (!value || typeof value !== "object" || !Array.isArray(value.pages)) throw new Error("not a review.json");
      return summaryOf(value);
    });
    if (rj.state === "bad") info.unreadable = true;

    var createdMs = meta && typeof meta.created_at === "string" ? Date.parse(meta.created_at) : NaN;
    info.createdMs = Number.isNaN(createdMs) ? null : createdMs;
    // `last`: the newest work event's time; else review.json's generated time;
    // else meta's created_at. Never a file's modified time.
    var generatedMs = rj.state === "ok" && typeof rj.value.generated_at === "string" ? Date.parse(rj.value.generated_at) : NaN;
    if (Number.isNaN(generatedMs)) generatedMs = null;
    var workMs = eventsStat ? newestWorkEvent(eventsFile, eventsStat) : null;
    info.lastMs = workMs !== null ? workMs : generatedMs !== null ? generatedMs : info.createdMs !== null ? info.createdMs : 0;

    var summary = null;
    var countsAsOf = null;
    var logIsNewer = eventsStat && (rj.state !== "ok" || eventsStat.mtimeMs > rj.stat.mtimeMs);
    if (logIsNewer && eventsStat.size <= CATALOG.REPROJECT_MAX_BYTES) {
      var projected = cached(eventsFile, function (text) {
        return summaryOf(projection.project(reviewId, parseEvents(text)));
      });
      if (projected.state === "ok") {
        summary = projected.value;
        countsAsOf = info.lastMs;
      }
    }
    if (!summary && rj.state === "ok") {
      summary = rj.value;
      // A log review.json has not caught up with: its counts are as of when
      // it was generated, and never later than `last`.
      countsAsOf = logIsNewer ? Math.min(generatedMs !== null ? generatedMs : rj.stat.mtimeMs, info.lastMs) : info.lastMs;
    }
    info.summary = summary || { title: null, pages: [], waiting: 0, ready: 0, total: 0, ended: false, agent_session_id: null };
    info.metaServedPath = meta && typeof meta.target_path === "string" && meta.target_path ? meta.target_path : null;
    info.summary = withOwnPageFirst(info.summary, info.metaServedPath, meta && typeof meta.source_path === "string" ? meta.source_path : null);
    info.countsAsOfMs = summary ? countsAsOf : null;
    // One of the review's own files could not be read just now.
    info.notRead = misses !== missesBefore;

    var sessionId = meta
      ? typeof meta.agent_session_id === "string" && meta.agent_session_id ? meta.agent_session_id : LEGACY
      : info.summary.agent_session_id || LEGACY;
    info.sessionId = protocol.isSafeId(sessionId) ? sessionId : LEGACY;

    info.servedPath = meta && typeof meta.target_path === "string" && meta.target_path ? meta.target_path : null;
    var source = meta && typeof meta.source_path === "string" && meta.source_path ? meta.source_path : null;
    // A SOURCE THAT IS THERE wins over a first source that is gone (spec
    // 20261015.01 R10): a review that followed its document out of a removed
    // worktree has the main copy later in its list.
    if (source && !exists(source) && meta && Array.isArray(meta.source_paths)) {
      for (var si = 0; si < meta.source_paths.length; si += 1) {
        var other = meta.source_paths[si];
        if (typeof other === "string" && other && other !== source && exists(other)) {
          source = other;
          info.followed = true;
          break;
        }
      }
    }
    info.docPath = source || info.servedPath;
    // What stable addresses need to pick the review's site (catalog_sites.js).
    info.sourcePath = source;
    info.notes = !!meta && meta.notes === true;
    // `lahe review retire`: it answers on no page and no Open stamps it.
    info.retired = !!meta && typeof meta.retired_at === "string";
    info.origins = meta && Array.isArray(meta.origins)
      ? meta.origins.filter(function (o) { return typeof o === "string" && /^https?:\/\//.test(o); })
      : [];
    return info;
  }

  /**
   * The review's dev server origin, or null. A registered http origin no static
   * server record of this session serves (by port), on a target LAHE would not
   * serve itself: a folder or a non-page file, or no target at all. A page file
   * with no covering record is a static review whose record was lost.
   */
  function devServerOrigin(info, servers) {
    if (info.servedPath) {
      var stat = statOrNull(info.servedPath);
      if (stat && stat.isFile() && PAGE_EXTENSIONS.indexOf(path.extname(info.servedPath).toLowerCase()) !== -1) return null;
    }
    var staticPorts = (servers.records || []).map(function (meta) { return String(meta.port); });
    for (var i = 0; i < info.origins.length; i += 1) {
      var port;
      try {
        var url = new URL(info.origins[i]);
        port = url.port || (url.protocol === "https:" ? "443" : "80");
      } catch (err) {
        continue;
      }
      if (staticPorts.indexOf(port) === -1) return info.origins[i];
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Every row
  // ---------------------------------------------------------------------------

  /** A state folder's subfolders: none when it is not there, an error when it cannot be listed. */
  function foldersIn(root) {
    var entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (err) {
      if (!foundFile.isMissing(err)) throw err;
      return [];
    }
    return entries
      .filter(function (entry) { return entry.isDirectory() && protocol.isSafeId(entry.name); })
      .map(function (entry) { return entry.name; })
      .sort();
  }

  var idsListed = null;

  function reviewIds() {
    idsListed = foldersIn(stateDir.reviewsRoot(dir));
    return idsListed;
  }

  /** The reviews as they are, else as they were last listed. */
  function listedIds() {
    try {
      return reviewIds();
    } catch (err) {
      if (idsListed === null) throw err;
      return idsListed;
    }
  }

  /**
   * A row's kind and whether Open can open it, with the helper serving pages
   * itself. The kinds follow the architecture's table:
   *
   *   openable   kind static, openable yes: the file is on disk and Lahe can
   *              serve it (a page, a Markdown file, or a folder of pages)
   *   worktree   kind worktree, openable yes: the worktree is gone and its
   *              site recorded the main checkout, which has the page
   *   via-agent  openable via-agent: a dev-server review, or a file Lahe
   *              cannot serve. Kind worktree with via-agent is the old rule
   *              for a worktree the registry never saw
   *   legacy     kind legacy: a `lahe add` script-line review
   *
   * `site` is what Open binds and what the row's address comes from. It is
   * read without naming anything.
   */
  function placeRow(info, sessionState, servers) {
    var kind;
    var devOrigin = null;
    // An old page server's record that covers the review's file: written by the
    // CLI, so it says this is a static review and names the root it was served at.
    var oldCover = info.servedPath && info.sessionId !== LEGACY ? coveringRecord(servers.records, info.servedPath) : null;
    if (info.sessionId === LEGACY) kind = "legacy";
    else if (!oldCover && (devOrigin = devServerOrigin(info, servers))) kind = "dev-server";
    else kind = "static";
    var openable;
    var candidate = null;
    var site = null;
    if (!info.docPath) {
      openable = info.unreadable ? "missing" : "via-agent";
    } else if (exists(info.docPath)) {
      openable = "via-agent";
      if (kind === "static") {
        var plan = siteTools.planOf({
          sourcePath: info.sourcePath,
          servedPath: info.servedPath,
          notes: info.notes,
          sessionId: info.sessionId,
          records: servers.records,
          landing: function (folder) { return landingFile(info, folder); }
        });
        if (plan) {
          var found = siteTools.siteFor(plan);
          var urlPath = siteTools.urlPathOf(plan, found);
          // Where `.lahe-source` mounts lead, to list a linked page by its real
          // path: the old page server's, and the site's own once it has any.
          site = {
            mounts: Object.assign({}, oldCover && oldCover.meta.mounts, found && found.site.mounts),
            mode: plan.mode,
            root: plan.root,
            file: plan.file,
            contained: plan.contained === true,
            url_path: urlPath,
            name: found ? found.name : null,
            address: found ? siteTools.addressOf(found.name, urlPath) : null,
            worktree: false
          };
          openable = "yes";
        }
      }
    } else {
      // A DOCUMENT WHOSE WORKTREE IS GONE is an ordinary document at its main
      // copy (spec 20261015.01 R12): Open, Pick this up and Launch work as for
      // any static row. Vouched only under the move rule (R13).
      var movedPlan = kind === "static" ? siteTools.movedPlanOf(info.docPath) : null;
      var gone = kind === "static" && !movedPlan ? siteTools.worktreeSiteFor(info.docPath) : null;
      if (movedPlan) {
        var movedFound = siteTools.siteFor(movedPlan);
        var movedUrl = siteTools.urlPathOf(movedPlan, movedFound);
        openable = "yes";
        site = {
          mounts: Object.assign({}, movedFound && movedFound.site.mounts),
          mode: movedPlan.mode,
          root: movedPlan.root,
          file: movedPlan.file,
          contained: movedPlan.contained === true,
          url_path: movedUrl,
          name: movedFound ? movedFound.name : null,
          address: movedFound ? siteTools.addressOf(movedFound.name, movedUrl) : null,
          worktree: false,
          moved: true
        };
      } else if (gone) {
        kind = "worktree";
        openable = "yes";
        site = { mode: null, root: null, file: null, url_path: gone.urlPath, name: gone.name, address: siteTools.addressOf(gone.name, gone.urlPath), worktree: true };
      } else {
        // The rule for a worktree the registry never saw: a server record a
        // page cannot write vouches that the root is in a worktree.
        var inWorktree = oldCover && typeof oldCover.meta.root === "string" && WORKTREE.test(oldCover.meta.root) &&
          staticServers.coveragePath(oldCover.meta, staticServers.spellingsOf(info.docPath)) !== null;
        candidate = inWorktree ? worktreeCandidate(info.docPath) : null;
        if (candidate) {
          kind = "worktree";
          openable = "via-agent";
        } else {
          openable = "missing";
        }
      }
    }
    return {
      info: info,
      kind: kind,
      origin: kind === "dev-server" ? devOrigin : null,
      openable: openable,
      candidate: candidate,
      site: site,
      record: oldCover ? oldCover.meta : null,
      unreadable: info.unreadable || sessionState === "bad"
    };
  }

  /**
   * The page a folder review opens on: the page its comments are on, else the
   * folder's entry page. The same choice openPathOf makes for a page server.
   */
  function landingFile(info, folder) {
    var summaryPages = info.summary && Array.isArray(info.summary.pages) ? info.summary.pages : [];
    for (var i = 0; i < summaryPages.length; i += 1) {
      var file = pageFileIn(folder, summaryPages[i] && summaryPages[i].path);
      if (file) return file;
    }
    var entry = staticServers.folderEntryPage(folder);
    return entry ? path.join(folder, entry) : null;
  }

  function foldable(placed) {
    var info = placed.info;
    if (info.unreadable || info.createdMs === null || info.createdMs >= FOLD_CUTOFF_MS) return false;
    if (!info.docPath) return false;
    if (SINGLE_PAGE_EXTENSIONS.indexOf(path.extname(info.docPath).toLowerCase()) === -1) return false;
    var stat = statOrNull(info.docPath);
    return !stat || stat.isFile();
  }

  function newestFirst(a, b) {
    if (a.info.lastMs !== b.info.lastMs) return b.info.lastMs - a.info.lastMs;
    if ((a.info.createdMs || 0) !== (b.info.createdMs || 0)) return (b.info.createdMs || 0) - (a.info.createdMs || 0);
    return a.info.id < b.info.id ? 1 : -1;
  }

  /** Group placed reviews into rows: old per-page reviews fold by folder. */
  function foldSession(placedList) {
    var groups = Object.create(null);
    var rows = [];
    placedList.forEach(function (placed) {
      if (!placed.foldable) {
        rows.push({ parts: [placed] });
        return;
      }
      var key = path.dirname(placed.info.docPath);
      (groups[key] = groups[key] || []).push(placed);
    });
    Object.keys(groups).forEach(function (key) {
      var parts = groups[key];
      if (parts.length < 2) rows.push({ parts: parts });
      else rows.push({ parts: parts.slice().sort(newestFirst), folder: key });
    });
    // SAME DOCUMENT, ONE ROW (phase 8). Two reviews of one document in one
    // session (a double start, or a re-review) are one row, newest first. A
    // legacy review with no path on record is keyed by its one page and title.
    var byDoc = Object.create(null);
    var merged = [];
    rows.forEach(function (row) {
      var key = row.folder ? null : documentKey(row.parts[0]);
      if (!key) {
        merged.push(row);
        return;
      }
      if (byDoc[key]) {
        byDoc[key].parts = byDoc[key].parts.concat(row.parts);
        byDoc[key].foldKind = "document";
        return;
      }
      byDoc[key] = row;
      merged.push(row);
    });
    merged.forEach(function (row) {
      if (row.folder) row.foldKind = "folder";
      row.parts.sort(newestFirst);
      row.lead = row.parts[0];
    });
    return merged;
  }

  function documentKey(placed) {
    var info = placed.info;
    if (info.unreadable) return null;
    // A moved document is keyed on its main copy, so its review folds with a
    // review made on the main copy in the same session (spec 20261015.01 R12).
    if (placed.site && placed.site.moved && placed.site.file) return "doc:" + placed.site.file;
    if (info.docPath) return "doc:" + info.docPath;
    var pages = info.summary && info.summary.pages ? info.summary.pages : [];
    if (info.sessionId === LEGACY && pages.length === 1 && pages[0].title) return "page:" + pages[0].path + "|" + pages[0].title;
    return null;
  }

  /**
   * A session's state and server records, read once per scan however many of
   * its reviews ask.
   */
  function sessionContexts() {
    var cache = Object.create(null);
    return function (sessionId) {
      if (!cache[sessionId]) {
        // Each half is read when first asked for: folding rows needs only the
        // state, and a session's server records are a folder listing and a
        // read per record.
        var state;
        var servers;
        cache[sessionId] = {
          get state() {
            if (state === undefined) state = readSession(sessionId).state;
            return state;
          },
          get servers() {
            if (servers === undefined) servers = serversOf(sessionId);
            return servers;
          }
        };
      }
      return cache[sessionId];
    };
  }

  /** One review, read and placed: what a row is made of. */
  function placeReview(reviewId, contextOf) {
    var info = readReview(reviewId);
    var ctx = contextOf(info.sessionId);
    var placed = placeRow(info, ctx.state, ctx.servers);
    placed.foldable = foldable(placed);
    return placed;
  }

  // ---------------------------------------------------------------------------
  // Placed reviews, kept while nothing they were made from moved
  // ---------------------------------------------------------------------------
  //
  // An open Library page asks for the whole list every 15 seconds, and reading
  // and placing one review is about 60 file system calls. A review that did not
  // change costs a stat of each file it was made from: its three state files
  // and its document. Kept only when those files say everything: not for a
  // folder review (its landing page is any file in the folder), nor for a
  // document that is gone or that Lahe cannot serve yet (what would change the
  // answer is somewhere else).

  var kept = Object.create(null);
  var stateFiles = Object.create(null);

  function statKey(stat) {
    return stat ? stat.mtimeMs + ":" + stat.size + ":" + stat.ino : "-";
  }

  /** The review's log, review.json and meta.json, resolved once: for a stat, never a read. */
  function filesOf(reviewId) {
    if (!stateFiles[reviewId]) {
      var events = stateDir.eventsPath(dir, reviewId);
      stateFiles[reviewId] = [events, path.join(path.dirname(events), stateDir.FILES.review), path.join(path.dirname(events), stateDir.FILES.meta)];
    }
    return stateFiles[reviewId];
  }

  function stateKeyOf(reviewId) {
    return filesOf(reviewId).map(function (file) { return statKey(statOrNull(file)); }).join("|");
  }

  /** The document's files as they are now, or null when they do not say everything. */
  function documentKeyNow(info) {
    var files = [info.sourcePath, info.servedPath].filter(Boolean);
    if (!files.length || info.followed) return null;
    var key = "";
    for (var i = 0; i < files.length; i += 1) {
      var stat = statOrNull(files[i]);
      if (!stat || !stat.isFile()) return null;
      var real;
      // A document moved aside and linked to from its old place is the same
      // file by its stat, and Lahe serves it from somewhere else.
      try { real = fs.realpathSync.native(files[i]); } catch (err) { return null; }
      key += statKey(stat) + ":" + real + "|";
    }
    return key;
  }

  /** placeReview, or the one kept from last time: {placed, built}. */
  function placedReview(reviewId, contextOf) {
    var from = typeof siteTools.answersFrom === "function" ? siteTools.answersFrom() : null;
    var held = kept[reviewId];
    var stateKey = stateKeyOf(reviewId);
    if (held && from && held.stateKey === stateKey && held.sites === from.sites && held.port === from.port) {
      var ctx = contextOf(held.placed.info.sessionId);
      if (held.state === ctx.state && held.servers === ctx.servers && held.docKey === documentKeyNow(held.placed.info)) {
        return { placed: held.placed, built: false };
      }
    }
    delete kept[reviewId];
    var missesBefore = misses;
    var placed = placeReview(reviewId, contextOf);
    if (misses !== missesBefore) {
      // `partial`: something it was placed from could not be read. `notRead`:
      // one of its own files, so its counts may be wrong too.
      placed.partial = true;
      placed.notRead = placed.info.notRead;
      return { placed: placed, built: true };
    }
    var docKey = from && (placed.openable === "yes" || placed.kind !== "static") ? documentKeyNow(placed.info) : null;
    if (docKey !== null) {
      var own = contextOf(placed.info.sessionId);
      kept[reviewId] = { placed: placed, stateKey: stateKey, docKey: docKey, sites: from.sites, port: from.port, state: own.state, servers: own.servers };
    }
    return { placed: placed, built: true };
  }

  /**
   * Placed reviews into the Library's rows: grouped by session, folded with
   * the Library's rule (foldSession), and named, with catalog.json read once.
   * The list and the menu bar's summary both fold with this, so a document
   * the Library shows as one row counts once in both.
   *
   * @param {object[]} parts placeReview results, in any order
   * @param {function} [contextOf] a sessionContexts() lookup to share
   * @returns {{sessions: object[], notice: string|null, sessionNames: object}}
   */
  function foldParts(parts, contextOf) {
    var context = contextOf || sessionContexts();
    var starsRead = store.read();
    var stars = starsRead.ok ? starsRead.data.stars : {};
    var names = starsRead.ok ? starsRead.data.names || {} : {};

    var bySession = Object.create(null);
    (parts || []).forEach(function (placed) {
      var sessionId = placed.info.sessionId;
      (bySession[sessionId] = bySession[sessionId] || []).push(placed);
    });

    var sessions = Object.keys(bySession).map(function (sessionId) {
      return {
        id: sessionId,
        state: context(sessionId).state,
        rows: foldSession(bySession[sessionId])
      };
    });

    // Titles and display names, across the whole list.
    var allRows = [];
    sessions.forEach(function (s) {
      s.rows.forEach(function (row) {
        var lead = row.lead.info;
        row.title = row.folder ? path.basename(row.folder) : lead.summary.title;
        row.file = row.folder ? null : lead.docPath ? path.basename(lead.docPath) : null;
        var folderPath = row.folder || (lead.docPath ? path.dirname(lead.docPath) : null);
        row.folderName = folderPath ? path.basename(folderPath) : null;
        row.pathHint = pathHint(folderPath);
        // The document itself (or the folded folder), ~ for the home folder.
        row.docHint = pathHint(row.folder || lead.docPath);
        allRows.push(row);
      });
    });
    allRows.forEach(function (row) {
      // The title, else just the file name: the path line under it carries
      // the folder (phase 8). Two rows may share a title; their path lines
      // tell them apart.
      row.displayName = row.title || row.file || row.folderName || row.lead.info.id;
      row.starred = row.parts.some(function (p) { return Object.prototype.hasOwnProperty.call(stars, p.info.id); });
      // The reviewer's own name: the lead's, else any part's.
      row.customName = null;
      row.parts.forEach(function (p) {
        if (!row.customName && Object.prototype.hasOwnProperty.call(names, p.info.id)) row.customName = String(names[p.info.id]);
      });
      if (Object.prototype.hasOwnProperty.call(names, row.lead.info.id)) row.customName = String(names[row.lead.info.id]);
    });

    var sessionNames = starsRead.ok ? starsRead.data.session_names || {} : {};
    sessions.forEach(function (s) {
      s.customName = Object.prototype.hasOwnProperty.call(sessionNames, s.id) ? String(sessionNames[s.id]) : null;
    });
    // `sessionNames` is every Library rename, including a session with no
    // review left to make a row.
    return { sessions: sessions, notice: starsRead.ok ? null : starsRead.code, sessionNames: sessionNames };
  }

  /** Every review, folded into rows, letting other requests in between slices. */
  async function scanAll() {
    var context = sessionContexts();
    var parts = [];
    var listed = Object.create(null);
    var units = 0;
    var ids = listedIds();
    for (var i = 0; i < ids.length; i += 1) {
      var one = placedReview(ids[i], context);
      parts.push(one.placed);
      listed[ids[i]] = true;
      units += one.built ? BUILD_UNITS : 1;
      if (units >= SLICE_UNITS) {
        units = 0;
        await nextTurn();
      }
    }
    Object.keys(kept).forEach(function (id) { if (!listed[id]) delete kept[id]; });
    Object.keys(stateFiles).forEach(function (id) { if (!listed[id]) delete stateFiles[id]; });
    await nextTurn();
    return foldParts(parts, context);
  }

  // ONE LOOK AT A TIME. Several Library pages ask on the same beat, and a slow
  // look would be started again beside itself. A caller that comes while one
  // runs shares the next one, never the one running: that may already have
  // passed over a review the caller just changed.
  var scanning = null;
  var scanNext = null;

  function scan() {
    if (scanNext) return scanNext;
    if (scanning) {
      scanNext = scanning.then(startScan, startScan);
      return scanNext;
    }
    return startScan();
  }

  function startScan() {
    scanNext = null;
    var mine = scanAll();
    var done = function () { if (scanning === mine) scanning = null; };
    scanning = mine;
    mine.then(done, done);
    return mine;
  }

  /**
   * The reviews that can be on one row with this one: a row never crosses a
   * session, so the rest are passed over on their meta.json alone. One whose
   * meta.json says nothing is read, as the list would. Null for no such review.
   */
  function sessionOf(reviewId) {
    var ids = listedIds();
    if (ids.indexOf(reviewId) === -1) return null;
    var context = sessionContexts();
    var own = placedReview(reviewId, context).placed;
    var parts = [];
    var metas = new Map(reviewFiles.read(dir).map(function (one) { return [one.id, one.meta]; }));
    ids.forEach(function (id) {
      if (id === reviewId) return parts.push(own);
      var meta = metas.get(id);
      var session = meta && typeof meta.agent_session_id === "string" && protocol.isSafeId(meta.agent_session_id) ? meta.agent_session_id : LEGACY;
      if (meta && session !== own.info.sessionId) return;
      var placed = placedReview(id, context).placed;
      if (placed.info.sessionId === own.info.sessionId) parts.push(placed);
    });
    return foldParts(parts, context);
  }

  /**
   * One review on its own, placed the way a list row's part is, with its
   * unread replies (the menu bar's summary, src/service/summary.js). The
   * summary caches these per review and folds them with foldParts, so it
   * never builds the whole list to answer.
   *
   * @param {string} reviewId
   * @param {{since?: number}} [options] `since` is the unread cutoff in ms
   * @returns {object} the placed part, plus `unread` ({count, questions,
   *   newest_at}); no comment text
   */
  function reviewPart(reviewId, options) {
    var placed = placedReview(reviewId, sessionContexts()).placed;
    return Object.assign({}, placed, { unread: unreadOf(reviewId, options && options.since) });
  }

  /** Every agent session id on disk, sorted. */
  function sessionIds() {
    return foldersIn(stateDir.agentSessionsRoot(dir)).filter(function (id) { return id !== LEGACY; });
  }

  /**
   * One agent session: whether it is closed, its own name, when it was
   * created, and its agent by the Library's liveness test (`watching`:
   * listening or working, else null). A closed or unreadable session is never
   * watching. Its folder is looked at once, however many of those ask.
   *
   * @param {string} sessionId
   * @param {number|string} [now]
   * `key` is the session folder's, and `settled` says the answer cannot
   * change until something is written into that folder: nobody is watching,
   * and no other session's monitor stands in for this one's. A reader that
   * keeps the answer asks sessionKey before asking again.
   *
   * @returns {{id: string, closed: boolean, name: string|null, started_at: string|null,
   *            watching: object|null, key: string, settled: boolean}}
   */
  function sessionAt(sessionId, now) {
    var nowMs = toMs(now);
    snapPass = Object.create(null);
    try {
      var got = readSession(sessionId);
      var open = got.state === "ok" && !got.value.closed_at;
      var snap = snapshotOf(sessionId);
      var watching = open ? watchingOf(sessionId, nowMs) : null;
      var primary = snap.monitor ? snap.monitor[HEARTBEAT.PRIMARY] : null;
      return {
        id: sessionId,
        closed: !open,
        name: got.state === "ok" ? agentSessions.cleanName(got.value.name) : null,
        started_at: got.state === "ok" && typeof got.value.created_at === "string" ? got.value.created_at : null,
        watching: watching,
        // Never read: not known to be closed or open.
        unknown: got.state === "unreadable",
        key: snap.key,
        settled: snap.settled && !watching && !(typeof primary === "string" && primary !== sessionId)
      };
    } finally {
      snapPass = null;
    }
  }

  /** The session folder's key, as sessionAt reports it: one lstat. */
  function sessionKey(sessionId) {
    return lookAtSession(sessionId).key;
  }

  /** Every agent session on disk, as sessionAt describes one. */
  function sessionsAt(now) {
    return sessionIds().map(function (id) {
      return sessionAt(id, now);
    });
  }

  // ---------------------------------------------------------------------------
  // The response
  // ---------------------------------------------------------------------------

  function requestOf(reviewId, nowMs, lookup) {
    var r = lookup(reviewId);
    if (!r || typeof r !== "object") return null;
    var answered = typeof r.answered_at === "string" && r.answered_at ? r.answered_at : null;
    if ((r.state === "done" || r.state === "refused") && answered) {
      if (nowMs - Date.parse(answered) >= CATALOG.ANSWER_SHOWN_MS) return null;
    }
    // The queue's requestsAt (Library 1.4) has already named the agent
    // (`by_name`, its name or its id).
    return {
      id: r.id,
      action: r.action,
      at: r.at,
      state: r.state,
      by_name: typeof r.by_name === "string" && r.by_name ? r.by_name : null,
      text: typeof r.text === "string" ? r.text : null,
      answered_at: answered,
      // Why an expired request expired (attach_changed, monitor_dead,
      // timeout), so the page can say which; null in every other state.
      reason: r.state === "expired" && typeof r.reason === "string" ? r.reason : null
    };
  }

  function attachedOf(nowMs) {
    var a = attachment(nowMs);
    if (!a || typeof a.session !== "string" || !protocol.isSafeId(a.session) || a.session === LEGACY) return null;
    // The queue's readAttached (Library 1.4) answers null for an attach with no
    // session behind it, and `watching` with the same liveness rule it uses to
    // hand out and expire requests. Taking its answer keeps the header and
    // Open from disagreeing.
    // `closed` is true when the attached session has been closed; the page
    // then reads it as no agent rather than one that stopped watching.
    return { session: a.session, name: nameOf(a.session), watching: a.watching === true, closed: a.closed === true };
  }

  /**
   * What names the root pages are served under: the row's site, else the old
   * page server record that covered it. Null for a row with neither.
   */
  function rootRecordOf(placed) {
    if (placed.site && typeof placed.site.root === "string") return { root: placed.site.root, mounts: placed.site.mounts };
    return placed.record;
  }

  /**
   * Where a page really lives, as the row's path line says it: from the
   * project root. A page behind a .lahe-source mount maps through the
   * server's mounts; the rendered page of a Markdown review is its .md. Never
   * the internal mount path.
   */
  function pageSource(placed, pagePath) {
    if (typeof pagePath !== "string" || !pagePath) return null;
    var info = placed.info;
    var clean;
    try {
      clean = decodeURIComponent(pagePath.split("?")[0]);
    } catch (err) {
      clean = pagePath.split("?")[0];
    }
    var name = clean.split("/").pop();
    // The review's own page: its file by name, or the server root's "/" when
    // the server is rooted at the page's folder.
    var meta0 = rootRecordOf(placed);
    // A one-page site's root page is "/": the review's own document, when the
    // site is rooted at the document's folder.
    var ownByRoot = clean === "/" && meta0 && ((info.metaServedPath && path.dirname(info.metaServedPath) === meta0.root) ||
      (info.docPath && path.dirname(info.docPath) === meta0.root));
    if (info.metaServedPath && (name === path.basename(info.metaServedPath) || ownByRoot)) {
      return shownPath(info.docPath || info.metaServedPath);
    }
    var meta = rootRecordOf(placed);
    var mounts = meta && meta.mounts && typeof meta.mounts === "object" ? meta.mounts : {};
    var prefixes = Object.keys(mounts);
    for (var i = 0; i < prefixes.length; i += 1) {
      var prefix = prefixes[i];
      if (clean.indexOf(prefix) === 0 && typeof mounts[prefix] === "string") {
        var rest = clean.slice(prefix.length);
        if (rest.split("/").indexOf("..") !== -1) return null;
        return shownPath(path.join(mounts[prefix], rest));
      }
    }
    if (clean.indexOf("/.lahe-source/") === 0) {
      // A mount this server no longer lists: say where inside it, not how.
      return clean.split("/").slice(3).join("/") || null;
    }
    if (meta && typeof meta.root === "string" && clean.charAt(0) === "/" && clean.split("/").indexOf("..") === -1) {
      return shownPath(path.join(meta.root, clean));
    }
    return null;
  }

  /** projectPath, but never an absolute path outside the home folder: null then. */
  function shownPath(file) {
    var shown = projectPath(file);
    return shown && shown.charAt(0) === "/" ? null : shown;
  }

  function rowOut(row, nowMs, servedUrl, lookup) {
    var lead = row.lead;
    var info = lead.info;
    var waiting = 0;
    var total = 0;
    // Counts are as of the row's `last` unless a part's are stale; then the
    // oldest stale part's time, so the page says so.
    var asOf = info.countsAsOfMs;
    var stalest = null;
    var pages = [];
    row.parts.forEach(function (p) {
      waiting += p.info.summary.waiting;
      total += p.info.summary.total;
      var partAsOf = p.info.countsAsOfMs;
      if (partAsOf !== null && partAsOf < p.info.lastMs && (stalest === null || partAsOf < stalest)) stalest = partAsOf;
      p.info.summary.pages.forEach(function (page) {
        if (!pages.some(function (q) { return q.path === page.path; })) {
          pages.push({ title: page.title, path: page.path, source: pageSource(p, page.path) });
        }
      });
    });
    if (stalest !== null) asOf = stalest;
    var out = {
      id: info.id,
      title: row.title,
      display_name: row.displayName,
      file: row.file,
      folder: row.folderName,
      path_hint: row.pathHint,
      // The document's path from its project root (worktree root, ~/.claude),
      // else its ~ path: the row's second line. Worked out here rather than
      // when rows are folded, because finding the project root walks up the
      // folders and only the list shows it.
      project_path: projectPath(row.folder || movedFile(lead) || info.docPath) || null,
      // "folder" for old per-page reviews folded by folder, "document" for
      // several reviews of one document; null for a single review.
      fold_kind: row.parts.length > 1 ? row.foldKind || "folder" : null,
      project: projectOf(row.folder || movedFile(lead) || info.docPath),
      last: iso(info.lastMs),
      waiting: waiting,
      total: total,
      counts_as_of: asOf === null ? null : iso(asOf),
      ended: info.summary.ended,
      retired: info.retired === true,
      served_url: servedUrl || null,
      openable: lead.openable,
      kind: lead.kind,
      starred: row.starred,
      // The reviewer's rename, or null. List only: describeReview, the drain
      // and every hand-off keep the original name.
      custom_name: row.customName || null,
      unreadable: row.parts.some(function (p) { return p.unreadable; }),
      request: requestOf(info.id, nowMs, lookup),
      pages: pages,
      folded_from: row.parts.slice(1).map(function (p) { return p.info.id; }).sort()
    };
    // The site's address, once it has one.
    out.address = lead.site && lead.site.address ? lead.site.address : null;
    // Moved out of a removed worktree: the row says so (spec 20261015.01 R12).
    out.moved = !!(lead.site && lead.site.moved);
    return out;
  }

  /** A moved row's main copy, or null. */
  function movedFile(placed) {
    return placed && placed.site && placed.site.moved ? placed.site.file : null;
  }

  /**
   * The catalog.list response.
   *
   * @param {number|string} now
   * @returns {Promise<object>}
   */
  async function list(now) {
    var nowMs = toMs(now);
    var scanned = await scan();
    if (nowMs - projectsAt >= PROJECT_KEEP_MS || nowMs < projectsAt) {
      projects = new Map();
      folderProjects = new Map();
      projectsAt = nowMs;
    }

    // A named site is served: its address is known without a probe, and a
    // worktree row's address shows the read-only copy, which is not "being
    // served now".
    scanned.sessions.forEach(function (s) {
      s.rows.forEach(function (row) {
        var named = row.lead.site;
        row.served = named && named.address && !named.worktree ? named.address : null;
      });
    });

    // The request queue is read once per list, not once per row.
    var lookup = requestsAt
      ? requestsAt(nowMs)
      : function (reviewId) { return requestFor(reviewId, nowMs); };
    var sinceTurn = 0;
    var sessions = [];
    for (var at = 0; at < scanned.sessions.length; at += 1) {
      var rowsOut = [];
      for (var rowAt = 0; rowAt < scanned.sessions[at].rows.length; rowAt += 1) {
        var each = scanned.sessions[at].rows[rowAt];
        rowsOut.push(rowOut(each, nowMs, each.served, lookup));
        sinceTurn += 1;
        if (sinceTurn >= ROWS_PER_SLICE) {
          sinceTurn = 0;
          await nextTurn();
        }
      }
      sessions.push(sessionOut(scanned.sessions[at], rowsOut));
    }
    function sessionOut(s, reviews) {
      reviews.sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : a.id < b.id ? 1 : -1; });
      var projects = [];
      reviews.forEach(function (r) {
        if (r.project && projects.indexOf(r.project) === -1) projects.push(r.project);
      });
      return {
        id: s.id,
        name: s.state === "ok" ? nameOf(s.id) : null,
        name_from_page: s.state === "ok" && nameFromPage(s.id),
        // The reviewer's rename of the card, or null. List only: every
        // hand-off keeps session.json's own name.
        custom_name: s.customName || null,
        projects: projects.sort(),
        watching: watchingOf(s.id, nowMs),
        away: awayOf(s.id, nowMs),
        last: reviews.length ? reviews[0].last : null,
        reviews: reviews
      };
    }
    sessions.sort(function (a, b) {
      if (a.last !== b.last) return a.last < b.last ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    });

    return {
      attached: attachedOf(nowMs),
      notice: scanned.notice,
      sessions: sessions
    };
  }

  /**
   * One review, for the drain and for `lahe session name --from-review`.
   *
   * @param {string} reviewId
   * @param {number|string} [now]
   * @returns {{review: string, session: string, display_name: string, title: string|null,
   *            path: string|null, kind: string, openable: string, candidate: string|null,
   *            site: object|null, served_path: string|null,
   *            watching: object|null, last: string, fold: string[]}|null}
   *   `display_name` is the name of the row the review shows on (a folded
   *   review's is its folder's). `path` is the document's own path on disk.
   *   `candidate` is the checked main-repository copy for a gone worktree.
   *   For Open: `site` is where Open binds (its mode, root, file, URL path, the
   *   name and address when the site is already named, and whether it is a gone
   *   worktree's read-only copy), or null when nothing vouches for serving the
   *   document; `served_path` is the file itself, `verified_path`
   *   a legacy review's document when it holds this review's own script line, `watching`
   *   the session's watcher as the list shows it, and `last` the review's own
   *   newest event time. `fold` is every review on the same row, this one
   *   included (just this one for a row that is not a fold), so Star can act
   *   on the whole row the way the list reads it.
   */
  function describeReview(reviewId, now) {
    if (!protocol.isSafeId(reviewId)) return null;
    var nowMs = toMs(now);
    var scanned = sessionOf(reviewId);
    if (!scanned) return null;
    for (var i = 0; i < scanned.sessions.length; i += 1) {
      var s = scanned.sessions[i];
      for (var j = 0; j < s.rows.length; j += 1) {
        var row = s.rows[j];
        for (var k = 0; k < row.parts.length; k += 1) {
          var part = row.parts[k];
          if (part.info.id !== reviewId) continue;
          return {
            review: reviewId,
            session: s.id,
            display_name: row.displayName,
            title: part.info.summary.title,
            path: part.info.docPath,
            kind: part.kind,
            openable: part.openable,
            candidate: part.candidate,
            origin: part.origin,
            site: part.site || null,
            served_path: part.info.servedPath,
            // A legacy review's document, only when it holds this review's
            // own script line; null otherwise and for every other kind.
            verified_path: part.kind === "legacy" ? ownScriptLineFile(part.info.docPath, reviewId) : null,
            watching: watchingOf(s.id, nowMs),
            retired: part.info.retired === true,
            last: iso(part.info.lastMs),
            fold: row.parts.map(function (p) { return p.info.id; }).sort()
          };
        }
      }
    }
    return null;
  }

  return {
    list: list,
    describeReview: describeReview,
    reviewIds: reviewIds,
    reviewPart: reviewPart,
    foldParts: foldParts,
    sessionIds: sessionIds,
    sessionAt: sessionAt,
    sessionKey: sessionKey,
    sessionsAt: sessionsAt
  };
}

// What the menu bar shows of a title and a path. Page-derived text, so it
// loses every control character (C0 and C1), every Unicode format character
// (the bidirectional overrides among them, which can make one name read as
// another), the line and paragraph separators (which break a menu row), and
// every lone surrogate half (which JSON carries as a bare \ud800 escape that
// the Mac app's decoder refuses, failing the whole answer). With the u flag,
// \p{Cs} matches only a lone half, never a real pair. It is cut by
// characters rather than UTF-16 units.
var MENU_TITLE_MAX = 120;
var MENU_PATH_HINT_MAX = 200;
var MENU_UNSAFE_CHARS = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;

/**
 * Page-derived text made safe to set as a menu title.
 *
 * @param {*} value
 * @param {number} max the most characters kept
 * @returns {string|null} null for anything that is not a string with something left in it
 */
function menuText(value, max) {
  if (typeof value !== "string") return null;
  var clean = value.replace(MENU_UNSAFE_CHARS, "");
  // Never more characters than UTF-16 units, so only a long one is split.
  if (clean.length > max) clean = Array.from(clean).slice(0, max).join("");
  clean = clean.trim();
  return clean || null;
}

/**
 * The reader's two inputs from the request queue (Library 1.4), spelled once so
 * the helper and the tests wire them the same way.
 *
 * @param {object} queue a catalog_requests.createQueue
 */
function queueInputs(queue) {
  return {
    attachment: queue.readAttached,
    requestFor: queue.requestFor,
    requestsAt: queue.requestsAt
  };
}

module.exports = {
  createReader: createReader,
  queueInputs: queueInputs,
  MENU_TITLE_MAX: MENU_TITLE_MAX,
  MENU_PATH_HINT_MAX: MENU_PATH_HINT_MAX,
  menuText: menuText
};
