/*
 * read-when: Changing how lahe add puts the layer on a page and mints its token, or when a page's script line is wrong.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { parseAdd, USAGE } from "../add/add-options.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";

export { USAGE };

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseAdd(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err(parsed.message + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const { addPage } = await import("../add/add-page.ts");
  return (await addPage(parsed.options, { by: "nobody" }, streams)).code;
}
