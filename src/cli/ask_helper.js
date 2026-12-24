/*
 * read-when: Looking for how a command asks the running server; it is ask-server.ts and find-server.ts in src/cli/server/.
 */

"use strict";

module.exports = Object.assign({}, require("./server/ask-server.ts"), require("./server/find-server.ts"));
