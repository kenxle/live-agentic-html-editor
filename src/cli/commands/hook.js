/*
 * read-when: Changing the Claude Code Stop hook, or when it blocks an agent's turn end wrongly or fails to block.
 */

// `lahe hook stop` is in src/cli/hook/. This is the path the dispatcher loads.

"use strict";

module.exports = { USAGE: require("../hook/run-hook.ts").USAGE, run: require("../hook/run-hook.ts").runHook };
