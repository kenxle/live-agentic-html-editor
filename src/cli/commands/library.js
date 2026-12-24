/*
 * read-when: Changing lahe library or lahe library answer, or when an agent is not attached to the Library.
 */

"use strict";

var options = require("../library/library-args.ts");
var command = require("../server/command.ts");

/** Each module loads when its action runs: answering must not load what starts a server. */
var ACTIONS = {
  print: function (args, dir, streams, now) {
    return require("../library/open-library.ts").openLibrary(args, dir, streams, now, require("./session.js").startHelper);
  },
  serve: function (args, dir, streams, now) {
    return require("../library/serve-request.ts").serveRequest(args, dir, streams, now);
  },
  answer: function (args, dir, streams, now) {
    return require("../library/answer-request.ts").answerRequest(args, dir, streams, now);
  }
};

async function run(argv, given) {
  var streams = command.streamsOf(given);
  var parsed = options.parseLibrary(argv);
  if (parsed.state === "help") {
    streams.out(options.USAGE + "\n");
    return 0;
  }
  if (parsed.state === "bad") {
    streams.err("lahe library: " + parsed.message + "\n");
    return 4;
  }
  var args = parsed.args;
  var found = command.stateDirFrom(args.stateDir, given);
  if (!found.ok) {
    streams.err("lahe library" + (args.action === "print" ? "" : " " + args.action) + ": " + found.why + "\n");
    return 4;
  }
  var now = given && typeof given.now === "number" ? given.now : Date.now();
  return ACTIONS[args.action](args, found.dir, streams, now);
}

module.exports = { USAGE: options.USAGE, run: run };
