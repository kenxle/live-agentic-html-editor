/*
 * read-when: Changing the options of lahe library.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../../contract/server-address.ts";
import { CATALOG } from "../../contract/library.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { isAnswerStatus } from "../../server/library/request-file.ts";
import type { AnswerStatus } from "../../server/library/request-file.ts";
import { ANSWER_STATUSES } from "../../server/library/requests.ts";

export type LibraryArgs =
  | {
      readonly action: "print";
      readonly session: SafeId | null;
      readonly name: string | null;
      readonly json: boolean;
      readonly port: number | null;
      readonly stateDir: string | null;
    }
  | {
      readonly action: "serve";
      readonly request: SafeId;
      readonly session: SafeId;
      readonly port: number | null;
      readonly stateDir: string | null;
    }
  | {
      readonly action: "answer";
      readonly request: SafeId;
      readonly session: SafeId;
      readonly status: AnswerStatus;
      readonly text: string;
      readonly stateDir: string | null;
    };
export type PrintArgs = Extract<LibraryArgs, { readonly action: "print" }>;
export type ServeArgs = Extract<LibraryArgs, { readonly action: "serve" }>;
export type AnswerArgs = Extract<LibraryArgs, { readonly action: "answer" }>;
export type ParsedLibrary =
  | { readonly state: "ok"; readonly args: LibraryArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string = [
  "usage: lahe library [--session <id>] [--name <name>] [--json] [--port <n>] [--state-dir <path>]",
  "       lahe library serve <request-id> --session <id> [--port <n>] [--state-dir <path>]",
  "       lahe library answer <request-id> --session <id> --status done|refused --text \"...\" [--state-dir <path>]",
  "",
  "  lahe library           start the helper if it is not running, then print the Library's",
  "                         address. It never opens a browser: run `open` on the URL it prints.",
  "  --session <id>         attach this agent session: the Library hands its requests to it.",
  "                         Without it, a new agent session (no reviews) is started and attached,",
  "                         and its monitor, drain and close commands are printed. The first time,",
  "                         run it bare; after that, pass the --session it printed.",
  "  --name <name>          your host's name for this agent: names the new session, or the --session one.",
  "  --json                 print {url, attached, helper_started, session, session_created} as one JSON line",
  "  --port <n>             the helper's port. Default " + String(DEFAULT_PORT),
  "",
  "  serve                  serve the document a legacy or worktree pickup names, as `lahe review`",
  "                         does. It reads the path itself, so no page text passes through a shell.",
  "                         --session is your own session, the one the request is for.",
  "",
  "  answer                 answer one request from the catalog_requests section of the drain.",
  "                         --session is your own session, the one the request is for.",
  "                         --text is at most " + String(CATALOG.ANSWER_TEXT_MAX) + " characters and shows on the Library row.",
  "",
  "Exit codes: " + String(CLI_EXIT.OK) + " done, " + String(CLI_EXIT.BAD_USAGE) + " bad usage or a refused answer."
].join("\n");

const VALUES = {
  print: ["--session", "--state-dir", "--port", "--name"],
  serve: ["--session", "--state-dir", "--port"],
  answer: ["--session", "--state-dir", "--port", "--status", "--text"]
} as const satisfies Record<LibraryArgs["action"], readonly string[]>;

type Given = ReadonlyMap<string, string>;

function bad(why: string): ParsedLibrary {
  return { state: "bad", message: why + "\n\n" + USAGE };
}

function isPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function settled(action: LibraryArgs["action"], request: string | null, given: Given, json: boolean): ParsedLibrary {
  const session = given.get("--session") ?? null;
  const port = given.get("--port");
  const shared = { port: port === undefined ? null : Number(port), stateDir: given.get("--state-dir") ?? null };
  if (session !== null && !isSafeId(session)) return bad("--session must be a safe id: " + String(SAFE_ID));
  if (action === "print") return { state: "ok", args: { action, session, name: given.get("--name") ?? null, json, ...shared } };
  if (request === null || request === "") {
    return bad(
      action === "answer"
        ? "answer needs the request id: lahe library answer <request-id> ..."
        : "serve needs the request id: lahe library serve <request-id> --session <id>"
    );
  }
  if (!isSafeId(request)) return bad("the request id must be a safe id: " + String(SAFE_ID));
  if (session === null) return bad(action + " needs --session <id>, your own session");
  if (action === "serve") return { state: "ok", args: { action, request, session, ...shared } };
  const status = given.get("--status");
  if (!isAnswerStatus(status)) return bad("answer needs --status " + ANSWER_STATUSES.join("|"));
  const text = given.get("--text");
  if (text === undefined) return bad('answer needs --text "...", which shows on the Library row');
  return { state: "ok", args: { action, request, session, status, text, stateDir: shared.stateDir } };
}

export function parseLibrary(argv: readonly string[]): ParsedLibrary {
  const left = [...argv];
  const [first] = left;
  const action = first === "answer" || first === "serve" ? first : "print";
  let request: string | null = null;
  if (action !== "print") {
    left.shift();
    if (left[0]?.startsWith("--") === false) request = left.shift() ?? null;
  }
  const values: readonly string[] = VALUES[action];
  const given = new Map<string, string>();
  let json = false;
  let help = false;
  for (let arg = left.shift(); arg !== undefined; arg = left.shift()) {
    let why: string | null = null;
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--json" && action === "print") {
      json = true;
    } else if (values.includes(arg)) {
      const value = left.shift();
      if (value === undefined) why = arg + " needs a value";
      else if (arg === "--port" && !isPort(Number(value))) why = "--port takes a port number";
      else given.set(arg, value);
    } else {
      why = "unknown option " + JSON.stringify(arg);
    }
    if (why !== null) return help ? { state: "help" } : bad(why);
  }
  return help ? { state: "help" } : settled(action, request, given, json);
}
