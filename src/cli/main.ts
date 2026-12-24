/*
 * read-when: Adding or routing a lahe command, or when a command name is not recognized.
 */

import fs from "node:fs";
import path from "node:path";
import { CLI_EXIT } from "../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../contract/helper-address.ts";
import { isJsonObject } from "../contract/json-object.ts";
import { CLONE } from "./server/clone.ts";
import type { Command } from "./server/command.ts";

export const COMMAND_NAMES = [
  "serve",
  "review",
  "write",
  "session",
  "add",
  "status",
  "reply",
  "monitor",
  "library",
  "style",
  "install",
  "uninstall",
  "menubar",
  "hook"
] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

export const COMMANDS: Readonly<Record<CommandName, () => Promise<Command>>> = {
  serve: () => import("./commands/serve.ts"),
  review: () => import("./commands/review.ts"),
  write: () => import("./commands/write.ts"),
  session: () => import("./commands/session.ts"),
  add: () => import("./commands/add.ts"),
  status: () => import("./commands/status.ts"),
  reply: () => import("./commands/reply.ts"),
  monitor: () => import("./commands/monitor.ts"),
  library: () => import("./commands/library.ts"),
  style: () => import("./commands/style.ts"),
  install: () => import("./commands/install.ts"),
  uninstall: async () => (await import("./commands/install.ts")).uninstall,
  menubar: () => import("./commands/menubar.ts"),
  hook: () => import("./commands/hook.ts")
};

export const USAGE: string = [
  "usage: lahe <command> [options]",
  "",
  "  serve   run the local helper on 127.0.0.1:" + String(DEFAULT_PORT) + " (configurable with --port)",
  "  review  start or continue a document review in an isolated agent session",
  "  write   open a Markdown file for notes on a blank page (creates it when it is new)",
  "  session list the agent sessions on this machine, or close, reopen, or take one over",
  "  add     add the library to a page and mint that review's token",
  "  status  print what is open right now, and whether the page is still connected",
  "  reply   write one correctly encoded reply line into your reply file",
  "  monitor watch locally for session work, print it, and exit (zero-token no-ops)",
  "  library print the Library's address and attach your session; answer its requests",
  "  style   install a document style folder for every page on this machine, or list them",
  "  install start the helper at login and restart it if it stops (run it yourself, in a terminal)",
  "  uninstall stop starting the helper at login; `lahe review` starts it on demand again",
  "  menubar show a hidden menu bar icon again, or rebuild it now (macOS)",
  "  hook    Claude Code's Stop hook: keeps a watcher running on your open sessions (installed for you)",
  "",
  "Run `lahe <command> --help` for a command's own options, and `lahe --version` for the version."
].join("\n");

const HELP: readonly string[] = ["--help", "-h", "help"];
const VERSION_WORDS: readonly string[] = ["--version", "-v", "version"];

function version(): string {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(CLONE, "package.json"), "utf8"));
  return isJsonObject(parsed) ? String(parsed["version"]) : "";
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "" || HELP.includes(command)) {
    process.stdout.write(USAGE + "\n");
    return command === undefined || command === "" ? CLI_EXIT.BAD_USAGE : CLI_EXIT.OK;
  }
  if (VERSION_WORDS.includes(command)) {
    process.stdout.write(version() + "\n");
    return CLI_EXIT.OK;
  }
  if (command === "monitor" && (env["CODEX_THREAD_ID"] || env["CODEX_SESSION_ID"]) && !rest.includes("--codex")) {
    rest.push("--codex");
  }
  const name = COMMAND_NAMES.find((one) => one === command);
  if (name === undefined) {
    process.stderr.write("lahe: unknown command " + JSON.stringify(command) + "\n\n" + USAGE + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  return (await COMMANDS[name]()).run(rest, { env });
}
