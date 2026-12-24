/*
 * read-when: Changing how lahe session opens and closes an agent's workstream, or when the helper stays up or stops at the wrong time.
 */

// `lahe session` is in src/cli/session/. This file parses, calls it, and keeps
// the names that `lahe library` and the tests use.

"use strict";

var protocol = require("../../shared/protocol.js");
var command = require("../server/command.ts");
var ensure = require("../server/ensure-server.ts");
var stopping = require("../server/stop-server.ts");
var sessionArgs = require("../session/session-args.ts");
var sessionRows = require("../session/session-rows.ts");
var runSession = require("../session/run-session.ts");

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

/** The parsed options in the flat shape the tests read, or {error}. */
function parse(argv) {
  var parsed = sessionArgs.parseSession(argv || []);
  if (parsed.state === "bad") return { error: parsed.message };
  if (parsed.state === "help") return { help: true };
  var args = Object.assign({ id: null, port: null, json: false }, parsed.args);
  if (args.action === "name-from-review") return Object.assign(args, { action: "name", fromReview: args.review });
  return args;
}

async function run(argv, options) {
  var opts = options || {};
  var streams = command.streamsOf(opts);
  var parsed = sessionArgs.parseSession(argv || []);
  if (parsed.state === "help") {
    streams.out(sessionArgs.USAGE + "\n");
    return protocol.CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe session: " + parsed.message + "\n\n" + sessionArgs.USAGE + "\n");
    return protocol.CLI_EXIT.BAD_USAGE;
  }
  return runSession.runSession(parsed.args, streams, typeof opts.now === "number" ? opts.now : undefined);
}

module.exports = {
  USAGE: sessionArgs.USAGE,
  ACTIONS: sessionArgs.ACTIONS,
  TAKEOVER_HINT: runSession.TAKEOVER_HINT,
  parse: parse,
  collect: function (input) {
    var nowMs = typeof input.nowMs === "number" ? input.nowMs : Date.now();
    return sessionRows.sessionRows({ dir: input.dir, nowMs: nowMs });
  },
  listLine: sessionRows.rowLine,
  watcherText: sessionRows.watcherText,
  stopVerifiedHelper: stopVerifiedHelper,
  startHelper: startHelper,
  run: run
};
