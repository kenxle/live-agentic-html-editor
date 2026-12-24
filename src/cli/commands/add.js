/*
 * read-when: Changing how lahe add puts the layer on a page and mints its token, or when a page's script line is wrong.
 */

"use strict";

var options = require("../add/add-options.ts");
var command = require("../server/command.ts");
var ensure = require("../server/ensure-server.ts");

/** For one case of test/unit/always_on.test.js, until CLI-6. */
async function startHelper(host, port, dir, more) {
  var ensured = await ensure.ensureServer(dir, port, more);
  if (ensured.state === "failed") throw new Error(ensured.why);
  return ensured.health;
}

async function run(argv, given) {
  var streams = command.streamsOf(given);
  var parsed = options.parseAdd(argv);
  if (parsed.state === "help") {
    streams.out(options.USAGE + "\n");
    return 0;
  }
  if (parsed.state === "bad") {
    streams.err(parsed.message + "\n");
    return 4;
  }
  return (await require("../add/add-page.ts").addPage(parsed.options, { by: "nobody" }, streams)).code;
}

module.exports = { USAGE: options.USAGE, startHelper: startHelper, run: run };
