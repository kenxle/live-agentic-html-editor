/*
 * read-when: Changing how lahe review enrolls a document in an agent session, or when a review opens on the wrong page.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import type { Mode } from "../review/open-review.ts";
import { parseReview, REVIEW_HELP, REVIEW_USAGE } from "../review/review-options.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";

export const USAGE: string = REVIEW_USAGE;

export async function run(argv: readonly string[], options: RunOptions = {}, mode?: Mode): Promise<number> {
  const streams = streamsOf(options);
  if (mode === undefined && argv[0] === "retire") {
    return (await import("../review/retire.ts")).retireReview(argv.slice(1), streams);
  }
  const parsed = parseReview(argv);
  if (parsed.state === "help") {
    streams.out(REVIEW_HELP + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe review: " + parsed.message + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const { openReview } = await import("../review/open-review.ts");
  return openReview(parsed.options, mode ?? { kind: "document" }, streams);
}
