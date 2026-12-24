/*
 * read-when: Changing lahe monitor and its exit codes, or when it stops waiting too early or keeps waiting after it should stop.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";
import { startCodexWatcher } from "../watch/codex-start.ts";
import type { CodexSeams } from "../watch/codex-start.ts";
import { runWatch, writeNow } from "../watch/run-watch.ts";
import type { WatchSeams } from "../watch/run-watch.ts";
import { parseWatch, USAGE } from "../watch/watch-args.ts";

export type MonitorOptions = RunOptions & CodexSeams & WatchSeams;

export { USAGE };

export async function run(argv: readonly string[], options: MonitorOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseWatch(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe monitor: " + parsed.message + "\n\n" + USAGE + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const found = stateDirFrom(parsed.args.stateDir, options);
  if (!found.ok) {
    streams.err("lahe monitor: " + found.why + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  if (parsed.args.codex) return startCodexWatcher(parsed.args, found.dir, streams, options.env ?? process.env, options);
  return runWatch(parsed.args, found.dir, { out: options.stdout ?? writeNow, err: streams.err }, undefined, options);
}
