/*
 * read-when: Changing lahe menubar show or rebuild, or when the menu bar icon will not come back or rebuild.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { runMenubar } from "../menubar/run-menubar.ts";
import type { MenuBarAsk, MenuBarSeams } from "../menubar/run-menubar.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";

export type MenuBarOptions = RunOptions & MenuBarSeams;

export const USAGE: string = [
  "usage: lahe menubar show [--state-dir <path>]",
  "       lahe menubar rebuild [--state-dir <path>]",
  "",
  "  show     bring back a menu bar icon you hid. Run it yourself, in a terminal.",
  "  rebuild  build the icon's app again now, from the clone `lahe install` recorded. It restarts",
  "           the icon only if it is running. The helper does this by itself when the source changes.",
  "",
  "  macOS only. `lahe install --menu-bar` adds the icon; `lahe uninstall` removes it."
].join("\n");

type Parsed =
  | { readonly state: "ok"; readonly ask: MenuBarAsk }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

function parse(argv: readonly string[]): Parsed {
  let action: MenuBarAsk["action"] | null = null;
  let stateDir: string | null = null;
  const list = argv.values();
  for (const arg of list) {
    if (arg === "--help" || arg === "-h") return { state: "help" };
    if (arg === "--state-dir") {
      const value = list.next().value;
      if (value !== undefined) {
        stateDir = value;
        continue;
      }
    } else if ((arg === "show" || arg === "rebuild") && action === null) {
      action = arg;
      continue;
    }
    return { state: "bad", message: "unknown or incomplete option " + JSON.stringify(arg) };
  }
  return action === null ? { state: "bad", message: "say show or rebuild" } : { state: "ok", ask: { action, stateDir } };
}

export async function run(argv: readonly string[], options: MenuBarOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parse(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return CLI_EXIT.OK;
  }
  if (parsed.state === "bad") {
    streams.err("lahe menubar: " + parsed.message + "\n\n" + USAGE + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  return runMenubar(parsed.ask, streams, options);
}
