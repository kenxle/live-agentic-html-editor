/*
 * read-when: Changing lahe reply, or when a reply line an agent wrote is rejected as malformed.
 */

// `lahe reply` is in src/cli/reply/. This is the path the dispatcher loads.

"use strict";

module.exports = { USAGE: require("../reply/reply-args.ts").USAGE, run: require("../reply/run-reply.ts").runReply };
