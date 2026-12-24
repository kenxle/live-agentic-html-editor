/*
 * read-when: Changing lahe library or lahe library answer, or when an agent is not attached to the Library.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { parseLibrary, USAGE } from "../library/library-args.ts";
import type { LibraryArgs } from "../library/library-args.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { RunOptions, Streams } from "../server/command.ts";

export { USAGE };

async function act(args: LibraryArgs, dir: string, streams: Streams, nowMs: number): Promise<number> {
  switch (args.action) {
    case "print": {
      const { openLibrary } = await import("../library/open-library.ts");
      const { ensureServer } = await import("../server/ensure-server.ts");
      return openLibrary(args, dir, streams, nowMs, ensureServer);
    }
    case "serve":
      return (await import("../library/serve-request.ts")).serveRequest(args, dir, streams, nowMs);
    case "answer":
      return (await import("../library/answer-request.ts")).answerRequest(args, dir, streams, nowMs);
  }
}

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseLibrary(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe library: " + parsed.message + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const { args } = parsed;
  const found = stateDirFrom(args.stateDir, options);
  if (!found.ok) {
    streams.err("lahe library" + (args.action === "print" ? "" : " " + args.action) + ": " + found.why + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  return act(args, found.dir, streams, options.now ?? Date.now());
}
