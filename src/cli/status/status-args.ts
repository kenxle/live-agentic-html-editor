/*
 * read-when: Changing the options of lahe status.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";

export interface StatusArgs {
  readonly session: string | null;
  readonly review: string | null;
  readonly json: boolean;
  readonly seenFile: string | null;
  readonly quiet: boolean;
  readonly stateDir: string | null;
  readonly handoffRev: number | null;
}
export type ParsedStatus =
  | { readonly state: "ok"; readonly args: StatusArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string = [
  "usage: lahe status [--session <id>] [--review <id>] [--json] [--seen-file <path>] [--quiet] [--state-dir <path>]",
  "",
  "  --review <id>        just this review. Default: all reviews in the selected scope",
  "  --session <id>       only reviews owned by this agent session",
  "  --handoff-rev <n>    refuse a queued wake from before a takeover (exit 6); needs --session",
  "  --json               one JSON line per unanswered ready item, then one summary line",
  "  --seen-file <path>   with --json: print only items (session, review, id, rev) not recorded,",
  "                       then record them in it. Optional, and no longer needed: work stays",
  "                       listed until a reply lands, so redelivery is the dedupe.",
  "  --quiet              print nothing when nothing is waiting on you.",
  "  --state-dir <path>   where the helper keeps its data, the same flag every command takes.",
  "                       Default $LAHE_STATE_DIR, then $XDG_STATE_HOME/lahe, then ~/.local/state/lahe.",
  "",
  "It lists the items an agent should act on: state ready, with no reply yet.",
  "It consumes nothing and acknowledges nothing.",
  "",
  "Exit codes: " + String(CLI_EXIT.OK) + " completed, " + String(CLI_EXIT.HELPER_UNREACHABLE) +
    " no helper and nothing on disk, " + String(CLI_EXIT.UNKNOWN_REVIEW) + " unknown review, " +
    String(CLI_EXIT.BAD_USAGE) + " bad usage or a closed session.",
  "`lahe monitor` adds " + String(CLI_EXIT.SESSION_CLOSED) + " (session closed) and " +
    String(CLI_EXIT.SESSION_TAKEN_OVER) + " (session taken over); both mean stop relaunching."
].join("\n");

const VALUE_FLAGS = ["--session", "--review", "--seen-file", "--state-dir"] as const;
type ValueFlag = (typeof VALUE_FLAGS)[number];

function isValueFlag(arg: string): arg is ValueFlag {
  return VALUE_FLAGS.some((flag) => flag === arg);
}

function bad(message: string): ParsedStatus {
  return { state: "bad", message };
}

export function parseStatus(argv: readonly string[]): ParsedStatus {
  const values: Partial<Record<ValueFlag, string>> = {};
  let json = false;
  let quiet = false;
  let handoffRev: number | null = null;
  let help = false;
  const list = argv.values();
  for (const arg of list) {
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--json") json = true;
    else if (arg === "--quiet") quiet = true;
    else if (arg === "--handoff-rev") {
      const rev = list.next().value;
      if (rev === undefined || !/^\d+$/.test(rev) || !Number.isSafeInteger(Number(rev))) {
        return bad("--handoff-rev needs a non-negative integer");
      }
      handoffRev = Number(rev);
    } else if (isValueFlag(arg)) {
      const value = list.next().value;
      if (value === undefined) return bad(arg + " needs a value");
      values[arg] = value;
    } else return bad("unknown option " + JSON.stringify(arg));
  }
  if (help) return { state: "help" };
  const session = values["--session"] ?? null;
  const review = values["--review"] ?? null;
  const seenFile = values["--seen-file"] ?? null;
  let message: string | null = null;
  if (review !== null && !isSafeId(review)) message = "--review must be a safe id: " + String(SAFE_ID);
  if (session !== null && !isSafeId(session)) message = "--session must be a safe id: " + String(SAFE_ID);
  if (seenFile !== null && !json) message = "--seen-file needs --json";
  if (message === null && seenFile !== null && session === null) {
    message = "--seen-file needs --session so one agent cannot receive another session's reviews";
  }
  if (quiet && !json) message = "--quiet needs --json";
  if (handoffRev !== null && session === null) message = "--handoff-rev needs --session";
  if (message !== null) return bad(message);
  return {
    state: "ok",
    args: { session, review, json, seenFile, quiet, stateDir: values["--state-dir"] ?? null, handoffRev }
  };
}
