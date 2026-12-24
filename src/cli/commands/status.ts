/*
 * read-when: Changing lahe status, or when it reports the wrong open items or page connection.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";
import { runStatus } from "../status/run-status.ts";
import type { StatusSeams } from "../status/run-status.ts";
import { parseStatus, USAGE } from "../status/status-args.ts";

export type StatusOptions = RunOptions & StatusSeams;

export { USAGE };

export async function run(argv: readonly string[], options: StatusOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseStatus(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe status: " + parsed.message + "\n\n" + USAGE + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const found = stateDirFrom(parsed.args.stateDir, options);
  if (!found.ok) {
    streams.err("lahe status: " + found.why + "\n");
    return CLI_EXIT.HELPER_UNREACHABLE;
  }
  return runStatus(parsed.args, found.dir, streams, options.now ?? Date.now(), options);
}
