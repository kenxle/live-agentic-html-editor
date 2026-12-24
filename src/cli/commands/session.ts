/*
 * read-when: Changing how lahe session opens and closes an agent's workstream, or when the server stays up or stops at the wrong time.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { streamsOf } from "../command.ts";
import type { RunOptions } from "../command.ts";
import { runSession } from "../session/run-session.ts";
import { parseSession, USAGE } from "../session/session-args.ts";

export { USAGE };

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseSession(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe session: " + parsed.message + "\n\n" + USAGE + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  return runSession(parsed.args, streams, options.now);
}
