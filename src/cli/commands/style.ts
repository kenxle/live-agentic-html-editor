/*
 * read-when: Changing lahe style add or list, or when an installed style is refused.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { FOLDER_HELP } from "../../server/rendering/style-install.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";
import { addStyles, listStyles } from "../style/run-style.ts";
import type { StyleAsk } from "../style/run-style.ts";

export const USAGE: string = [
  "usage: lahe style add <folder>... [--state-dir <path>]",
  "       lahe style list [--state-dir <path>]",
  "",
  "  add   check a downloaded style folder and install it for every Lahe page on this",
  "        machine. The folder's name is the style's id. Installing the same id again",
  "        replaces it",
  "  list  print each installed style's id, name and version",
  "",
  "A page uses an installed style through one line: in HTML,",
  '  <link rel="stylesheet" href="./.lahe-styles/<id>/style.css">',
  "directly after the ./.lahe-doc-style.css link; in Markdown, the frontmatter line",
  "  lahe-style: <id>",
  "To remove a style, delete its folder from the styles folder `list` names.",
  "",
  FOLDER_HELP
].join("\n");

type Parsed =
  | { readonly state: "ok"; readonly ask: StyleAsk; readonly stateDir: string | null }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

function parse(argv: readonly string[]): Parsed {
  let action: string | null = null;
  const folders: string[] = [];
  let stateDir: string | null = null;
  let help = false;
  const list = argv.values();
  const bad = (message: string): Parsed => (help ? { state: "help" } : { state: "bad", message });
  for (const arg of list) {
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--state-dir") {
      const value = list.next().value;
      if (value === undefined) return bad("--state-dir needs a value");
      stateDir = value;
    } else if (arg.startsWith("--")) return bad("unknown option " + JSON.stringify(arg));
    else if (action === null) action = arg;
    else folders.push(arg);
  }
  if (action === null) return bad("name an action: add or list");
  if (action !== "add" && action !== "list") return bad("unknown action " + JSON.stringify(action));
  if (action === "add" && folders.length === 0) return bad("name the style folder to add");
  if (action === "list" && folders.length > 0) return bad("list takes no folders");
  if (help) return { state: "help" };
  return { state: "ok", ask: action === "add" ? { action, folders } : { action }, stateDir };
}

export function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parse(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return Promise.resolve(CLI_EXIT.OK);
  }
  if (parsed.state === "bad") {
    streams.err("lahe style: " + parsed.message + "\n\n" + USAGE + "\n");
    return Promise.resolve(CLI_EXIT.BAD_USAGE);
  }
  const found = stateDirFrom(parsed.stateDir, options);
  if (!found.ok) {
    streams.err("lahe style: " + found.why + "\n");
    return Promise.resolve(CLI_EXIT.BAD_USAGE);
  }
  const { ask } = parsed;
  return Promise.resolve(ask.action === "add" ? addStyles(found.dir, ask.folders, streams) : listStyles(found.dir, streams));
}
