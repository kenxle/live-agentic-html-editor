/*
 * read-when: Changing lahe status, or when it reports the wrong open items or page connection.
 */

// `lahe status` is in src/cli/status/. This file parses, calls it, and keeps the
// names the monitor, the session command and the tests use.

"use strict";

var command = require("../server/command.ts");
var args = require("../status/status-args.ts");
var runStatus = require("../status/run-status.ts");
var drain = require("../status/drain.ts");
var drainLines = require("../status/drain-line.ts");
var openItems = require("../status/open-items.ts");
var requests = require("../status/library-requests.ts");
var served = require("../status/served-at.ts");
var machine = require("../status/machine-lines.ts");
var text = require("../status/status-text.ts");
var which = require("../status/which-reviews.ts");
var itemStatus = require("../../domain/item-status.ts");
var protocol = require("../../shared/protocol.js");
var libraryReader = require("../../server/library/reader.ts");

async function run(argv, options) {
  var opts = options || {};
  var streams = command.streamsOf(opts);
  var parsed = args.parseStatus(argv || []);
  if (parsed.state === "help") {
    streams.out(args.USAGE + "\n");
    return protocol.CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe status: " + parsed.message + "\n\n" + args.USAGE + "\n");
    return protocol.CLI_EXIT.BAD_USAGE;
  }
  var found = command.stateDirFrom(parsed.args.stateDir, opts);
  if (!found.ok) {
    streams.err("lahe status: " + found.why + "\n");
    return protocol.CLI_EXIT.HELPER_UNREACHABLE;
  }
  var nowMs = typeof opts.now === "number" ? opts.now : Date.now();
  return runStatus.runStatus(parsed.args, found.dir, streams, nowMs, opts);
}

function drainLine(where, item, asDrain, takenOverAt) {
  var placed = where.page ? Object.assign({ page: where.page }, item) : item;
  return drainLines.drainLine(where.review, placed, { drain: !!asDrain, takenOverAt: takenOverAt || null });
}

function sitePages(dir, ready) {
  return { tools: served.sitePages(dir, drain.printedPort(ready)) };
}

function servedVia(dir, review, pages) {
  var meta = { target_paths: review.targets, source_path: review.source, notes: review.notes };
  return served.servedAt(meta, review.session, pages.tools);
}

function seenAs(running, silent) {
  if (silent) return "silent";
  return running ? "up" : "none";
}

function readerDescriber(dir, nowMs) {
  return requests.describer(dir, nowMs, function () {
    var file = require("../status/service-list.ts").serviceFile(dir);
    return libraryReader.createReader({ dir: dir, pages: served.sitePages(dir, drain.printedPort(file)) });
  });
}

module.exports = {
  USAGE: args.USAGE,
  run: run,
  isUnansweredReady: itemStatus.isUnansweredReady,
  itemsOf: openItems.itemsOf,
  lastItemAt: openItems.lastItemAt,
  ago: text.ago,
  excerpt: text.excerpt,
  PAGE_TEXT_LABEL: text.PAGE_TEXT_LABEL,
  livenessLine: text.livenessLine,
  drainLine: drainLine,
  leanValue: drainLines.leanValue,
  summaryNeeded: drain.summaryNeeded,
  sitePages: sitePages,
  servedVia: servedVia,
  servedViaLine: served.servedLine,
  pagesLines: function (ready, running, silent) {
    return machine.pagesLines(ready, seenAs(running, silent));
  },
  installLines: function (dir, ready, running) {
    return machine.installLines(dir, ready, seenAs(running, false));
  },
  menubarLines: machine.menubarLines,
  readerDescriber: readerDescriber,
  reviewsOnDisk: which.reviewsOnDisk,
  ownerOfReview: function (dir, reviewId) {
    return which.createReviewIndex(dir).ownerOf(reviewId) || "legacy";
  }
};
