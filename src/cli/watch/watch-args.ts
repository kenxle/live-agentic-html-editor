/*
 * read-when: Changing the options of lahe monitor.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";

const MAX_INTERVAL_SECONDS = 3600;

export interface WatchArgs {
  readonly sessions: readonly [SafeId, ...SafeId[]];
  readonly intervalSeconds: number;
  readonly codex: boolean;
  readonly handoffRevisions: ReadonlyMap<string, number>;
  readonly stateDir: string | null;
}
export type ParsedWatch =
  | { readonly state: "ok"; readonly args: WatchArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string = [
  "usage: lahe monitor --session <id> [--session <id> ...] [--interval <seconds>] [--codex] [--state-dir <path>]",
  "",
  "Polls session-scoped status locally. When work is waiting it prints one line",
  "naming the drain and relaunch commands, then exits.",
  "Idle polls invoke no model and print nothing.",
  "In Codex, --codex starts a watcher and returns; real work arrives via codex queue.",
  "",
  "  --session <id>       required agent-session owner. Give it more than once to watch several",
  "                       sessions with one monitor; the first is the primary. A session that",
  "                       closes or is taken over is dropped with a line, and the rest are watched",
  "                       on; its exit code is used only when no session is left.",
  "  --interval <seconds> local polling interval; default " + String(MONITOR.INTERVAL_SECONDS),
  "  --codex             watch outside the turn; queue real work to CODEX_THREAD_ID",
  "  --handoff-rev <n>    guard the preceding --session against a stale queued re-arm",
  "  --state-dir <path>   same state root used by review and status",
  "",
  "Exit codes:",
  "  " + String(CLI_EXIT.OK) + "  new work waiting; drain it, handle it, then relaunch",
  "  " + String(CLI_EXIT.BAD_USAGE) + "  bad usage, an unknown session, or another monitor already running",
  "  " + String(CLI_EXIT.SESSION_CLOSED) + "  the agent session is closed; monitoring has ended, do not relaunch",
  "  " + String(CLI_EXIT.SESSION_TAKEN_OVER) + "  another agent took this session over; do not relaunch"
].join("\n");

const VALUE_FLAGS = ["--session", "--seen-file", "--interval", "--state-dir", "--handoff-rev"] as const;
type ValueFlag = (typeof VALUE_FLAGS)[number];

function isValueFlag(arg: string): arg is ValueFlag {
  return VALUE_FLAGS.some((flag) => flag === arg);
}

function readSessions(ids: ReadonlySet<string>): WatchArgs["sessions"] | string {
  const [first, ...rest] = ids;
  if (first === undefined || first === "") return "--session is required";
  const unsafe = "--session must be a safe id: " + String(SAFE_ID);
  if (!isSafeId(first)) return unsafe;
  const others = rest.filter(isSafeId);
  return others.length === rest.length ? [first, ...others] : unsafe;
}

export function parseWatch(argv: readonly string[]): ParsedWatch {
  const sessions = new Set<string>();
  const handoffRevisions = new Map<string, number>();
  let last: string | null = null;
  let intervalSeconds: number = MONITOR.INTERVAL_SECONDS;
  let codex = false;
  let stateDir: string | null = null;
  let help = false;
  const bad = (message: string): ParsedWatch => (help ? { state: "help" } : { state: "bad", message });
  const list = argv.values();
  for (const arg of list) {
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--codex") codex = true;
    else if (isValueFlag(arg)) {
      const value = list.next().value;
      if (value === undefined) return bad(arg + " needs a value");
      switch (arg) {
        case "--session":
          sessions.add(value);
          last = value;
          break;
        case "--handoff-rev":
          if (last === null || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
            return bad("--handoff-rev needs a non-negative integer after its --session");
          }
          handoffRevisions.set(last, Number(value));
          break;
        case "--interval":
          intervalSeconds = Number(value);
          if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > MAX_INTERVAL_SECONDS) {
            return bad("--interval must be an integer from 1 through " + String(MAX_INTERVAL_SECONDS));
          }
          break;
        case "--state-dir":
          stateDir = value;
          break;
        case "--seen-file":
          break;
      }
    } else return bad("unknown option " + JSON.stringify(arg));
  }
  if (help) return { state: "help" };
  const watched = readSessions(sessions);
  if (typeof watched === "string") return bad(watched);
  return { state: "ok", args: { sessions: watched, intervalSeconds, codex, handoffRevisions, stateDir } };
}
