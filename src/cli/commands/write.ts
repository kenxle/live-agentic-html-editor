/*
 * read-when: Changing lahe write for notes on a blank page, or when it refuses a path.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { parseWrite, WRITE_USAGE } from "../review/review-options.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";

export const USAGE: string = WRITE_USAGE;

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseWrite(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe write: " + parsed.message + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const notes = (await import("../review/notes-path.ts")).prepareNotes(parsed.target);
  if (notes.state === "refused") {
    streams.err("lahe write: " + notes.why + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  if (notes.created) streams.out("  created   " + notes.file + "\n");
  const review = await import("./review.ts");
  return review.run([notes.file, ...parsed.rest], options, { kind: "notes", folder: notes.folder });
}
