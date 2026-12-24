/*
 * read-when: Changing the options of lahe hook, or what it prints when something about it goes wrong.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import type { CliExitCode } from "../../contract/agent-commands.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";
import { decideStop } from "./stop-decision.ts";
import type { StopFacts } from "./stop-decision.ts";

export const USAGE: string = [
  "usage: lahe hook stop [--state-dir <path>]",
  "",
  "Claude Code's Stop hook. Reads the hook's JSON on stdin. When a Lahe session this",
  "agent started is open and has no live monitor, prints",
  '{"decision":"block","reason":"..."} with the command that starts the watcher again.',
  "Otherwise, and on any error, prints nothing. Always exits 0.",
  "",
  "npm run install-skills adds it to ~/.claude/settings.json under hooks.Stop."
].join("\n");

export interface HookOptions extends RunOptions, Pick<StopFacts, "pidAlive" | "bootedAtMs"> {
  readonly stdin?: string | undefined;
}

function readStdin(): string {
  return process.stdin.isTTY ? "" : fs.readFileSync(0, "utf8");
}

function stateDirIn(argv: readonly string[]): string | null {
  const at = argv.lastIndexOf("--state-dir");
  return at === -1 ? null : (argv[at + 1] ?? null);
}

export function runHook(argv: readonly string[], options: HookOptions = {}): Promise<CliExitCode> {
  const { out } = streamsOf(options);
  try {
    if (argv.includes("--help") || argv.includes("-h")) out(USAGE + "\n");
    else if (argv[0] === "stop") {
      const payload: unknown = JSON.parse(options.stdin ?? readStdin());
      const { pidAlive, bootedAtMs } = options;
      const decision = decideStop(payload, { env: options.env ?? process.env, stateDir: stateDirIn(argv), pidAlive, bootedAtMs });
      if (decision !== null) out(JSON.stringify(decision) + "\n");
    }
  } catch {
    return Promise.resolve(CLI_EXIT.OK);
  }
  return Promise.resolve(CLI_EXIT.OK);
}
