/*
 * read-when: Changing lahe write for notes on a blank page, or when it refuses a path.
 */

"use strict";

var command = require("../server/command.ts");
var options = require("../review/review-options.ts");

async function run(argv, given) {
  var streams = command.streamsOf(given);
  var parsed = options.parseWrite(argv);
  if (parsed.state === "help") {
    streams.out(options.WRITE_USAGE + "\n");
    return 0;
  }
  if (parsed.state === "bad") {
    streams.err("lahe write: " + parsed.message + "\n");
    return 4;
  }
  var notes = require("../review/notes-path.ts").prepareNotes(parsed.target);
  if (notes.state === "refused") {
    streams.err("lahe write: " + notes.why + "\n");
    return 4;
  }
  if (notes.created) streams.out("  created   " + notes.file + "\n");
  return require("./review.js").run([notes.file].concat(parsed.rest), given, { kind: "notes", folder: notes.folder });
}

module.exports = { USAGE: options.WRITE_USAGE, run: run };
