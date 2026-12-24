/*
 * read-when: Changing lahe install or uninstall, or when the helper does not start at login.
 */

// `lahe install` and `lahe uninstall` are in src/cli/install/. This is the path
// the dispatcher loads. The options of `run` are the streams and the seams of
// the tests in one object.

"use strict";

var streamsOf = require("../server/command.ts").streamsOf;
var parts = require("../install/install-parts.ts");
var installing = require("../install/run-install.ts");

module.exports = {
  USAGE: parts.USAGE,
  INSTALL_WAIT_MS: parts.INSTALL_WAIT_MS,
  run: function (argv, options) { return installing.runInstall(argv || [], streamsOf(options), options); },
  uninstall: { run: function (argv, options) { return installing.runUninstall(argv || [], streamsOf(options), options); } }
};
