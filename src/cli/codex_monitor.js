/*
 * read-when: Following the old path of the Codex watcher to where it moved.
 */

import { runFromCommandLine } from "./watch/codex-worker.ts";

export * from "./watch/codex-worker.ts";

if (import.meta.main) runFromCommandLine(process.argv.slice(2));
