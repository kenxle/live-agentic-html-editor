/*
 * read-when: Changing lahe monitor and its exit codes, or when it stops waiting too early or keeps waiting after it should stop.
 */

// `lahe monitor` is in src/cli/watch/. This file parses, calls it, and keeps the
// names the tests use.

"use strict";

var command = require("../server/command.ts");
var args = require("../watch/watch-args.ts");
var codexStart = require("../watch/codex-start.ts");
var runWatch = require("../watch/run-watch.ts");
var wakeLine = require("../watch/wake-line.ts");
var protocol = require("../../shared/protocol.js");

async function run(argv, options) {
  var opts = options || {};
  var streams = command.streamsOf(opts);
  var parsed = args.parseWatch(argv || []);
  if (parsed.state === "help") {
    streams.out(args.USAGE + "\n");
    return protocol.CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe monitor: " + parsed.message + "\n\n" + args.USAGE + "\n");
    return protocol.CLI_EXIT.BAD_USAGE;
  }
  var found = command.stateDirFrom(parsed.args.stateDir, opts);
  if (!found.ok) {
    streams.err("lahe monitor: " + found.why + "\n");
    return protocol.CLI_EXIT.BAD_USAGE;
  }
  if (parsed.args.codex) return codexStart.startCodexWatcher(parsed.args, found.dir, streams, opts.env || process.env, opts);
  var line = { out: opts.stdout || runWatch.writeNow, err: streams.err };
  return runWatch.runWatch(parsed.args, found.dir, line, undefined, opts);
}

module.exports = { USAGE: args.USAGE, ACTION_REQUIRED: wakeLine.ACTION_REQUIRED, run: run };
