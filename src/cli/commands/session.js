/*
 * read-when: Changing how lahe session opens and closes an agent's workstream, or when the helper stays up or stops at the wrong time.
 */

// Open and close durable agent workstreams, and lease the shared helper only
// while at least one workstream is open.

"use strict";

var protocol = require("../../shared/protocol.js");
var stateDir = require("../../service/state_dir.js");
var sessions = require("../../service/agent_sessions.js");
var sourceStamp = require("../../service/source_stamp.js");
var catalogReader = require("../../service/catalog_reader.js");

var command = require("../server/command.ts");
var ensure = require("../server/ensure-server.ts");
var finding = require("../server/find-server.ts");
var lastClose = require("../server/last-close.ts");
var stopping = require("../server/stop-server.ts");
var statusCommand = require("./status.js");
var projection = require("../../service/projection.js");
var eventLog = require("../../service/log.js");

// Every action `lahe session` accepts. parse() validates against this list, so
// a test can read the real actions instead of restating them.
var ACTIONS = ["list", "close", "reopen", "takeover", "name"];
var USAGE = [
  "usage: lahe session <list|close|reopen|takeover|name> [session-id] [--port <n>] [--state-dir <path>] [--json]",
  "",
  "  list      every agent session on this machine, open ones first. Read-only: it takes no id",
  "            and changes nothing. This is how you FIND a session id.",
  "  close     end a session, keep its review history",
  "  reopen    reopen a closed session you already own",
  "  takeover  explicitly continue another agent's session, only when the human asks for it.",
  "            --name \"<name>\" records the human's name for your session at the same time.",
  "            While the session's agent is listening it is refused, unless --request <id> names",
  "            the pending Library request (Pick this up, or Launch) that asked for it",
  "  name      lahe session name <id> \"<name>\": the human's name for this session, shown on",
  "            the reviewer's rail so they know which agent to check. \"\" clears it.",
  "            lahe session name <id> --from-review <review> names it after that review's",
  "            document, as the Library shows it",
  "",
  "  --json    with list: one JSON object per session, then one summary line"
].join("\n");

function parse(argv) {
  var list = argv || [];
  var action = list[0] || null;
  // `list` is the only action that takes no id: it is the command an agent runs
  // BECAUSE it has no id yet. Its options therefore start one slot earlier.
  var listing = action === "list";
  // `name` takes the name itself as its second positional, and an empty one is
  // a real answer (it clears the name), so it is read before the options.
  var naming = action === "name";
  var out = { action: action, id: listing ? null : list[1] || null, port: null, stateDir: null, json: false };
  var start = listing ? 1 : 2;
  if (naming && list[2] === "--from-review") {
    // The Library's Launch: name the session after a review's display name,
    // read here from the state dir, so the title never passes through a shell.
    if (!protocol.isSafeId(list[3])) return { error: "--from-review takes a review id: lahe session name <id> --from-review <review>" };
    out.fromReview = String(list[3]);
    start = 4;
  } else if (naming) {
    if (list.length < 3 || /^--/.test(String(list[2]))) return { error: "name takes a session id and a name: lahe session name <id> \"<name>\"" };
    out.name = String(list[2]);
    start = 3;
  }
  for (var i = start; i < list.length; i += 1) {
    if (list[i] === "--json") out.json = true;
    else if (list[i] === "--name" && list[i + 1] !== undefined && action === "takeover") out.name = String(list[(i += 1)]);
    else if (list[i] === "--request" && list[i + 1] !== undefined && action === "takeover") out.request = String(list[(i += 1)]);
    else if (list[i] === "--port" && list[i + 1] !== undefined) out.port = Number(list[(i += 1)]);
    else if (list[i] === "--state-dir" && list[i + 1] !== undefined) out.stateDir = list[(i += 1)];
    else return { error: "unknown or incomplete option " + JSON.stringify(list[i]) };
  }
  if (listing) {
    if (out.port !== null) return { error: "list takes no --port" };
    return out;
  }
  if (ACTIONS.indexOf(out.action) === -1) {
    return { error: "expected " + ACTIONS.slice(0, -1).join(", ") + ", or " + ACTIONS[ACTIONS.length - 1] };
  }
  if (out.json) return { error: "--json is only for `lahe session list`" };
  if (!protocol.isSafeId(out.id)) return { error: "session id must match " + String(protocol.SAFE_ID) };
  if (out.port !== null && (!Number.isInteger(out.port) || out.port < 1 || out.port > 65535)) return { error: "--port takes a port number" };
  return out;
}

/**
 * Stop the server this state folder names (src/cli/server/stop-server.ts).
 *
 * @returns {Promise<boolean>} false when there is none here to stop
 */
async function stopVerifiedHelper(dir, why, session) {
  var stopped = await stopping.stopServer(dir, why || "it gave no reason", session);
  if (stopped.state === "not-ours") throw new Error("refusing to stop an unverified pid from service.json");
  if (stopped.state === "silent") throw new Error("the helper did not answer (" + stopped.why + "), so it was not stopped");
  if (stopped.state === "failed") throw new Error(stopped.why);
  return stopped.state === "stopped";
}

/**
 * Make sure a server this clone can talk to is running, and leave a current one
 * where it is (src/cli/server/ensure-server.ts).
 *
 * @returns {Promise<{started: boolean, stale: boolean, keptForReviewer: string|null}>}
 *   `keptForReviewer` is the sentence saying why a server older than its code
 *   was left running
 */
async function startHelper(dir, port, options) {
  var ensured = await ensure.ensureServer(dir, port, options);
  if (ensured.state === "failed") throw new Error(ensured.why);
  return {
    started: ensured.change === "started" || ensured.change === "replaced",
    stale: ensured.change === "kept" || (ensured.change === "replaced" && ensured.why === "older-code"),
    keptForReviewer: ensured.change === "kept" ? ensured.sentence : null
  };
}

// ---------------------------------------------------------------------------
// `lahe session list`
// ---------------------------------------------------------------------------
//
// WHY IT EXISTS. A human says "claim the lahe session" and the agent has no id.
// Every other session action needs one, so without this command the agent's
// only move was to guess, or to go looking through its HOST's sessions, which
// are a different thing entirely (2026-08-20). This command is read-only: it
// starts nothing, stops nothing, and marks nothing seen.
//
// It reuses the routing and work definitions rather than restating them:
// ownership comes from status.ownerOfReview, an item counts as work only
// through record.isUnansweredReady (status.isUnansweredReady), and watcher
// liveness comes from the session store's own liveness helper.

/** The unanswered ready work in one review, read straight off the log. */
function reviewWork(dir, reviewId) {
  var events;
  try {
    events = eventLog.createEventLog({ dir: dir }).read(reviewId);
  } catch (err) {
    return { unanswered: 0, oldestUnansweredAt: null, lastItemAt: null };
  }
  if (!events.length) return { unanswered: 0, oldestUnansweredAt: null, lastItemAt: null };
  var items = statusCommand.itemsOf(projection.project(reviewId, events));
  var open = items.filter(statusCommand.isUnansweredReady);
  var oldest = null;
  open.forEach(function (item) {
    // WHEN IT LAST BECAME WORK, not when the card was opened. A card reworded a
    // minute ago is a minute of waiting, and "oldest unanswered 1d" about it is
    // the staleness signal this whole branch exists to take away. Same order as
    // routes.js unansweredWork: waiting_since first, so a comment released from
    // Hold is as old here as it is on the rail.
    var at = item.waiting_since || item.reviewer_last_changed_at || item.card_first_created_at || null;
    if (typeof at === "string" && at && (!oldest || at < oldest)) oldest = at;
  });
  return { unanswered: open.length, oldestUnansweredAt: oldest, lastItemAt: statusCommand.lastItemAt(items) };
}

function newest() {
  var best = null;
  for (var i = 0; i < arguments.length; i += 1) {
    var at = arguments[i];
    if (typeof at === "string" && at && (!best || at > best)) best = at;
  }
  return best;
}

/**
 * One row per agent session on disk, open first and newest activity first.
 *
 * @param {{dir: string, nowMs?: number}} input
 */
function collect(input) {
  var spec = input || {};
  var dir = spec.dir;
  var nowMs = typeof spec.nowMs === "number" ? spec.nowMs : Date.now();
  var store = sessions.createStore({ dir: dir });

  var owners = Object.create(null);
  statusCommand.reviewsOnDisk(dir).forEach(function (reviewId) {
    var owner = statusCommand.ownerOfReview(dir, reviewId);
    if (!owners[owner]) owners[owner] = [];
    owners[owner].push(reviewId);
  });

  var rows = store.list().map(function (session) {
    var owned = owners[session.id] || [];
    var unanswered = 0;
    var oldestUnansweredAt = null;
    var lastItemAt = null;
    owned.forEach(function (reviewId) {
      var work = reviewWork(dir, reviewId);
      unanswered += work.unanswered;
      if (work.oldestUnansweredAt && (!oldestUnansweredAt || work.oldestUnansweredAt < oldestUnansweredAt)) {
        oldestUnansweredAt = work.oldestUnansweredAt;
      }
      lastItemAt = newest(lastItemAt, work.lastItemAt);
    });
    var liveness = store.liveness(session.id, {
      unanswered: unanswered,
      oldestUnansweredAt: oldestUnansweredAt,
      nowMs: nowMs
    });
    var monitorAt = liveness[protocol.AGENT_LIVENESS.FIELD.MONITOR_AT];
    return {
      id: session.id,
      name: sessions.cleanName(session.name),
      open: !session.closed_at,
      closed_at: session.closed_at || null,
      handoff_rev: sessions.handoffRev(session),
      reviews: owned.length,
      unanswered_ready: unanswered,
      liveness: liveness,
      last_activity_at: newest(
        session.created_at,
        session.taken_over_at,
        session.closed_at,
        liveness[protocol.AGENT_LIVENESS.FIELD.ACTIVITY_AT],
        monitorAt,
        lastItemAt
      )
    };
  });

  rows.sort(function (a, b) {
    if (a.open !== b.open) return a.open ? -1 : 1;
    var left = a.last_activity_at || "";
    var right = b.last_activity_at || "";
    if (left !== right) return left < right ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
  return rows;
}

/**
 * Whether anything on this machine is listening to this session, and when the
 * agent last answered.
 *
 * THIS IS THE OPERATOR'S VIEW, not the reviewer's. The reviewer's rail says how
 * long it has been since a reply and never mentions watchers, because a watcher
 * is our plumbing and not something they can act on. Here the plumbing is
 * exactly the point: this column is how a human finds the session whose agent
 * wandered off.
 *
 * `listening` is a merged verdict over three facts the helper reads off the
 * machine: something holds the session's wake feed open, a monitor heartbeat is
 * fresh and its pid still exists, or a lahe command ran recently. Null means the
 * machine could not be asked, which prints as unknown rather than as nobody.
 */
function watcherText(row, nowMs) {
  var listening = row.liveness[protocol.AGENT_LIVENESS.FIELD.LISTENING];
  var replyAt = row.liveness[protocol.AGENT_LIVENESS.FIELD.LAST_REPLY_AT];
  var word = listening === true ? "listening" : listening === false ? "no watcher" : "watcher unknown";
  var replied = replyAt ? statusCommand.ago(replyAt, nowMs) : null;
  return replied ? word + ", replied " + replied : word;
}

function listLine(row, nowMs) {
  return (
    row.id +
    // Quoted with JSON's rules, so a name with spaces or quotes stays one field.
    (row.name ? "  " + JSON.stringify(row.name) : "") +
    "  " +
    (row.open ? "open" : "closed " + row.closed_at) +
    "  handoff " + row.handoff_rev +
    "  reviews " + row.reviews +
    "  unanswered " + row.unanswered_ready +
    "  " + watcherText(row, nowMs)
  );
}

/**
 * Is there a Library request (pickup or launch) with this id, asking for this
 * session: pending for an agent, or a launch the helper ran itself and
 * answered? The same queue check add.js makes for --adopt.
 */
function confirmedByLibrary(dir, sessionId, requestId) {
  if (!protocol.isSafeId(requestId)) return false;
  try {
    var catalogRequests = require("../../service/catalog_requests.js");
    return catalogRequests.createQueue({ dir: dir }).confirms(requestId, sessionId, Date.now());
  } catch (err) {
    return false;
  }
}

var TAKEOVER_HINT = "claim one with: lahe session takeover <id> (requires the human's explicit request)";

async function runList(args, opts) {
  var out = opts.stdout;
  var err = opts.stderr;
  var nowMs = typeof opts.now === "number" ? opts.now : Date.now();
  var found = command.stateDirFrom(args.stateDir);
  if (!found.ok) { err("lahe session: " + found.why + "\n"); return 1; }
  var dir = found.dir;

  // Ask the machine who is listening BEFORE reading the rows. This process is
  // about to exit, so the rail's take-the-last-answer rule would leave every
  // session reading "watcher unknown".
  try {
    var store = sessions.createStore({ dir: dir });
    await store.warmWatching(store.openSessions().map(function (session) { return session.id; }));
  } catch (error) { /* an unwarmed probe prints unknown, which is honest */ }

  var rows;
  try { rows = collect({ dir: dir, nowMs: nowMs }); }
  catch (error) { err("lahe session: " + error.message + "\n"); return 1; }

  if (args.json) {
    rows.forEach(function (row) { out(JSON.stringify(row) + "\n"); });
    out(JSON.stringify({
      sessions: rows.length,
      open: rows.filter(function (row) { return row.open; }).length,
      unanswered_ready: rows.reduce(function (sum, row) { return sum + row.unanswered_ready; }, 0),
      state_dir: dir
    }) + "\n");
    return protocol.CLI_EXIT.OK;
  }

  if (rows.length === 0) {
    // A plain sentence rather than an error: no sessions is a normal state, and
    // an agent that just arrived needs to be told that in words.
    out("no agent sessions in " + stateDir.agentSessionsRoot(dir) + "\n");
    return protocol.CLI_EXIT.OK;
  }
  rows.forEach(function (row) { out(listLine(row, nowMs) + "\n"); });
  out(TAKEOVER_HINT + "\n");
  return protocol.CLI_EXIT.OK;
}

async function run(argv, options) {
  var opts = options || {};
  var streams = command.streamsOf(opts);
  var out = streams.out;
  var errOut = streams.err;
  if ((argv || []).indexOf("--help") !== -1 || (argv || []).indexOf("-h") !== -1) {
    out(USAGE + "\n");
    return protocol.CLI_EXIT.OK;
  }
  var args = parse(argv);
  if (args.error) {
    errOut("lahe session: " + args.error + "\n\n" + USAGE + "\n");
    return protocol.CLI_EXIT.BAD_USAGE;
  }
  if (args.action === "list") return runList(args, { stdout: out, stderr: errOut, now: opts.now });
  var found = command.stateDirFrom(args.stateDir);
  if (!found.ok) { errOut("lahe session: " + found.why + "\n"); return 1; }
  var dir = found.dir;
  var store = sessions.createStore({ dir: dir });
  try {
    if (args.action === "name") {
      var newName = args.name;
      if (args.fromReview) {
        var described = catalogReader.createReader({ dir: dir }).describeReview(args.fromReview, opts.now);
        if (!described) throw new Error("no review " + JSON.stringify(args.fromReview) + " in " + dir);
        if (described.session !== args.id) {
          throw new Error(
            "review " + args.fromReview + " belongs to agent session " + described.session + ", not " + args.id
          );
        }
        // A page title can run long: cut it where a word ends, not mid-word.
        newName = sessions.fitName(described.display_name);
      }
      var renamed = store.setName(args.id, newName, args.fromReview ? { source: sessions.NAME_SOURCE_PAGE } : undefined);
      out(
        "agent session " + args.id +
          (renamed.name ? " is named " + JSON.stringify(renamed.name) : " has no name now") + "\n"
      );
    } else if (args.action === "close") {
      // Only the session closes. Its pages stay at their addresses, served by
      // the helper, for as long as the helper runs.
      store.close(args.id);
      var last = { server: "was-not-running" };
      if (store.openSessions().length === 0) {
        last = await lastClose.closeLastSession(
          dir, args.id, typeof opts.now === "number" ? opts.now : Date.now(), "the last open agent session closed"
        );
      }
      if (last.server === "failed") throw new Error(last.why);
      out(
        "agent session " + args.id + " closed; review history kept" +
          (last.server === "stopped" ? "; shared helper stopped" : "") +
          (last.server === "left-running" ? "; shared helper left running" + last.why : "") + "\n"
      );
    } else {
      var handedOff = args.action === "takeover";
      // A HANDOFF OF A SESSION SOMEONE IS WATCHING IS THE HUMAN'S CALL. The
      // Library asks the human first, naming the agent that is listening; the
      // CLI has no way to ask, so it refuses. Takeover of a closed session, or
      // one nobody is listening to, cuts nobody off and goes ahead.
      // The Library's confirmed handoff ends here: "Pick this up" and "Launch a
      // new agent" both finish with this command, carrying the pending
      // request's id. A pending request for THIS session is the human's
      // confirmation, and only the Library page (its own token) makes one.
      var someoneListens = function () {
        return handedOff && sessions.isListening(store, args.id, Date.now()) && !confirmedByLibrary(dir, args.id, args.request);
      };
      var refused = someoneListens();
      var port = finding.serverPort(dir, args.port);
      // Asked before the session changes, so a helper that does not answer ends
      // the command with nothing done. The wait can be long: look again after it.
      var live = refused ? null : await finding.findAnswering(dir, port);
      var elsewhere = refused || live ? null : await ensure.ourServerElsewhere(dir, port);
      if (elsewhere) throw new Error(elsewhere.why);
      if (refused || someoneListens()) {
        process.stderr.write(
          "lahe session: agent session " + args.id + " has an agent listening to it right now, so it is not " +
            "taken over from here. A handoff of a session someone is watching is confirmed by your human from the " +
            "Library page, and the request it makes names the command to run. Ask them.\n"
        );
        return protocol.CLI_EXIT.BAD_USAGE;
      }
      var session = handedOff
        ? store.takeover(args.id, args.name !== undefined ? { name: args.name } : undefined)
        : store.reopen(args.id);
      var helperRun = await startHelper(dir, port, {
        session: args.id,
        found: live ? { state: "ours", health: live } : { state: "none" }
      });
      var helperNote = "; shared helper already running";
      if (helperRun.started) helperNote = helperRun.stale ? "; shared helper restarted" : "; shared helper started";
      // The helper line below says why: an open review page, or a busy helper.
      else if (helperRun.keptForReviewer) helperNote = "; shared helper left running";
      var message =
        "agent session " + args.id + (handedOff ? " taken over explicitly" : " reopened") +
          helperNote +
          "\n";
      // Never a silent bounce: a restart drops every open review page's
      // connection for a moment, and the person watching that page is owed the
      // reason.
      if (helperRun.keptForReviewer) {
        message += "  helper    " + helperRun.keptForReviewer + "\n";
      } else if (helperRun.stale) {
        message +=
          "  helper    " + sourceStamp.REASON + ", so it was stopped and started again\n" +
          "            any review page open right now goes unreachable for a moment and reconnects on its own\n";
      }
      if (handedOff) {
        message +=
          "  handoff   " + session.handoff_rev + "  (older lahe monitor processes exit with " +
            protocol.CLI_EXIT.SESSION_TAKEN_OVER + ")\n" +
          "  catch-up  lahe status --session " + args.id + " --json\n" +
          "            handle every unanswered item before you start watching\n" +
          sessions.commandBlock({ dir: dir, session: args.id });
      }
      out(message);
    }
    return protocol.CLI_EXIT.OK;
  } catch (err) {
    errOut("lahe session: " + err.message + "\n");
    return 1;
  }
}

module.exports = {
  USAGE: USAGE,
  ACTIONS: ACTIONS,
  TAKEOVER_HINT: TAKEOVER_HINT,
  parse: parse,
  collect: collect,
  listLine: listLine,
  watcherText: watcherText,
  stopVerifiedHelper: stopVerifiedHelper,
  startHelper: startHelper,
  run: run
};
