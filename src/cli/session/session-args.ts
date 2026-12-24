/*
 * read-when: Changing the options of lahe session.
 */

import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";

interface Where {
  readonly stateDir: string | null;
}
export type SessionArgs =
  | (Where & { readonly action: "list"; readonly json: boolean })
  | (Where & { readonly action: "close" | "reopen"; readonly id: SafeId; readonly port: number | null })
  | (Where & {
      readonly action: "takeover";
      readonly id: SafeId;
      readonly port: number | null;
      readonly name: string | null;
      readonly request: string | null;
    })
  | (Where & { readonly action: "name"; readonly id: SafeId; readonly name: string })
  | (Where & { readonly action: "name-from-review"; readonly id: SafeId; readonly review: SafeId });
export type ParsedSession =
  | { readonly state: "ok"; readonly args: SessionArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const ACTIONS = ["list", "close", "reopen", "takeover", "name"] as const;

export const USAGE: string = [
  "usage: lahe session <list|close|reopen|takeover|name> [session-id] [--port <n>] [--state-dir <path>] [--json]",
  "",
  "  list      every agent session on this machine, open ones first. Read-only: it takes no id",
  "            and changes nothing. This is how you FIND a session id.",
  "  close     end a session, keep its review history",
  "  reopen    reopen a closed session you already own",
  "  takeover  explicitly continue another agent's session, only when the human asks for it.",
  "            --name \"<name>\" records the human's name for your session at the same time.",
  "            While the session's agent is listening it is refused, unless --request <id> names",
  "            the pending Library request (Pick this up, or Launch) that asked for it",
  "  name      lahe session name <id> \"<name>\": the human's name for this session, shown on",
  "            the reviewer's rail so they know which agent to check. \"\" clears it.",
  "            lahe session name <id> --from-review <review> names it after that review's",
  "            document, as the Library shows it",
  "",
  "  --json    with list: one JSON object per session, then one summary line"
].join("\n");

interface Options {
  json: boolean;
  port: number | null;
  stateDir: string | null;
  name: string | null;
  request: string | null;
}

function bad(message: string): ParsedSession {
  return { state: "bad", message };
}

function optionsFrom(action: string | undefined, rest: readonly string[]): Options | string {
  const out: Options = { json: false, port: null, stateDir: null, name: null, request: null };
  const list = rest.values();
  for (const arg of list) {
    if (arg === "--json") {
      out.json = true;
      continue;
    }
    const takes =
      arg === "--port" || arg === "--state-dir" || ((arg === "--name" || arg === "--request") && action === "takeover");
    const value = takes ? list.next().value : undefined;
    if (value === undefined) return "unknown or incomplete option " + JSON.stringify(arg);
    if (arg === "--port") out.port = Number(value);
    else if (arg === "--state-dir") out.stateDir = value;
    else if (arg === "--name") out.name = value;
    else out.request = value;
  }
  return out;
}

export function parseSession(argv: readonly string[]): ParsedSession {
  if (argv.includes("--help") || argv.includes("-h")) return { state: "help" };
  const [action, id, third, fourth] = argv;
  let given: string | null = null;
  let fromReview: SafeId | null = null;
  let start = action === "list" ? 1 : 2;
  if (action === "name") {
    if (third === "--from-review") {
      if (!isSafeId(fourth)) return bad("--from-review takes a review id: lahe session name <id> --from-review <review>");
      fromReview = fourth;
      start = 4;
    } else {
      if (third === undefined || third.startsWith("--")) {
        return bad("name takes a session id and a name: lahe session name <id> \"<name>\"");
      }
      given = third;
      start = 3;
    }
  }
  const options = optionsFrom(action, argv.slice(start));
  if (typeof options === "string") return bad(options);
  const { stateDir, port } = options;
  if (action === "list") {
    if (port !== null) return bad("list takes no --port");
    return { state: "ok", args: { action, json: options.json, stateDir } };
  }
  if (action !== "close" && action !== "reopen" && action !== "takeover" && action !== "name") {
    return bad("expected " + ACTIONS.slice(0, -1).join(", ") + ", or " + String(ACTIONS.at(-1)));
  }
  if (options.json) return bad("--json is only for `lahe session list`");
  if (!isSafeId(id)) return bad("session id must match " + String(SAFE_ID));
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) return bad("--port takes a port number");
  if (action === "name") {
    if (fromReview !== null) return { state: "ok", args: { action: "name-from-review", id, review: fromReview, stateDir } };
    return { state: "ok", args: { action, id, name: given ?? "", stateDir } };
  }
  if (action === "takeover") {
    return { state: "ok", args: { action, id, port, name: options.name, request: options.request, stateDir } };
  }
  return { state: "ok", args: { action, id, port, stateDir } };
}
