/*
 * read-when: Changing how lahe monitor wakes Codex, or when queued review work does not reach a Codex conversation.
 */

// The watcher of a Codex conversation runs from this path. It is in
// src/cli/watch/codex-worker.ts.
"use strict";

var worker = require("./watch/codex-worker.ts");

if (require.main === module) {
  worker.codexWorker(process.argv.slice(2)).then(function (code) {
    process.exitCode = code;
  }).catch(function (error) {
    process.stderr.write(error.stack + "\n");
    process.exitCode = 1;
  });
}
