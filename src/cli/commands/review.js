/*
 * read-when: Changing how lahe review enrolls a document in an agent session, or when a review opens on the wrong page.
 */

"use strict";

var command = require("../server/command.ts");
var options = require("../review/review-options.ts");

/** `mode` is lahe write's: { kind: "notes", folder } (write.js). */
async function run(argv, given, mode) {
  var streams = command.streamsOf(given);
  if (!mode && argv[0] === "retire") return require("../review/retire.ts").retireReview(argv.slice(1), streams);
  var parsed = options.parseReview(argv);
  if (parsed.state === "help") {
    streams.out(options.REVIEW_HELP + "\n");
    return 0;
  }
  if (parsed.state === "bad") {
    streams.err("lahe review: " + parsed.message + "\n");
    return 4;
  }
  return require("../review/open-review.ts").openReview(parsed.options, mode || { kind: "document" }, streams);
}

module.exports = { USAGE: options.REVIEW_USAGE, run: run };
