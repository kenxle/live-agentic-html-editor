/*
 * read-when: Changing the options of lahe add.
 */

import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { FILE_ORIGIN } from "./target.ts";

export interface AddOptions {
  readonly target: string;
  readonly isNew: boolean;
  readonly adopt: boolean;
  readonly remove: boolean;
  readonly only: boolean;
  readonly origins: readonly string[];
  readonly source: string | null;
  readonly review: SafeId | null;
  readonly session: SafeId | null;
  readonly port: number | null;
  readonly stateDir: string | null;
}
export type ParsedAdd =
  | { readonly state: "ok"; readonly options: AddOptions }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string = [
  "usage: lahe add <file-or-directory> [options]",
  "",
  "  <file-or-directory>  an .html file gets the script line written into it. Anything else",
  "                       (a directory, a layout template) is treated as a dev server and the",
  "                       line is printed with a reminder comment. Before pasting it, wrap the",
  "                       line in your framework's actual development-only conditional.",
  "                       For a folder of HTML pages that is the document itself, use",
  "                       `lahe review <folder>`: it serves the folder and writes nothing.",
  "",
  "  --new                mint a second review even though the file already carries one.",
  "  --review <id>        re-attach this page to a review that already exists, by id. Use it when a",
  "                       rebuild stripped the script line and the page did not match by path.",
  "  --session <id>       enroll or reuse only reviews owned by this open agent session.",
  "  --adopt              with --review and --session: take a review from before sessions into this",
  "                       session, old comments and all. Only for a Library pick-up that is pending",
  "                       for this session; `lahe library serve` passes it. A review that already",
  "                       belongs to a session is never moved.",
  "  --only               keep this review to the page it was given. Our static server serves the",
  "                       page's whole folder, and by default the rail follows the reviewer onto",
  "                       every page in it. Use this when that folder holds files they did not ask",
  "                       to review: a Downloads folder, a Desktop. It cannot be undone on a review.",
  "  --remove             take the script line back out of the page and change nothing else.",
  "                       The review's history stays where it is; see `Removing it` in the README.",
  "  --origin <origin>    an origin to register for this review. Repeatable. A static file needs",
  "                       none: a page opened from disk sends the origin " + FILE_ORIGIN + ".",
  "  --source <path>      where this page's source lives, so an agent edits the template rather",
  "                       than build output the next build overwrites.",
  "  --port <n>           the helper's port. Default " + String(DEFAULT_PORT) + ", which is fixed on purpose:",
  "                       the page carries it in its script tag and has no way to learn a new one.",
  "  --state-dir <path>   where the helper keeps its data. Default $LAHE_STATE_DIR, then",
  "                       $XDG_STATE_HOME/lahe, then ~/.local/state/lahe."
].join("\n");

export const REVIEW_OR_NEW: string = "--review names a review to re-attach to and --new mints a fresh one; pick one.\n\n" + USAGE;

const FLAGS = { "--new": "isNew", "--adopt": "adopt", "--only": "only", "--remove": "remove" } as const;
const VALUES = {
  "--origin": "origin",
  "--review": "review",
  "--session": "session",
  "--source": "source",
  "--port": "port",
  "--state-dir": "stateDir"
} as const;

type Flag = (typeof FLAGS)[keyof typeof FLAGS];
type Value = (typeof VALUES)[keyof typeof VALUES];

function isFlag(name: string): name is keyof typeof FLAGS {
  return Object.hasOwn(FLAGS, name);
}

function isValue(name: string): name is keyof typeof VALUES {
  return Object.hasOwn(VALUES, name);
}

function bad(message: string): ParsedAdd {
  return { state: "bad", message: message + "\n\n" + USAGE };
}

function isPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function parseAdd(argv: readonly string[]): ParsedAdd {
  const flags = new Set<Flag>();
  const values = new Map<Value, string>();
  const origins: string[] = [];
  let target: string | null = null;
  const left = [...argv];
  for (let arg = left.shift(); arg !== undefined; arg = left.shift()) {
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const name = equals === -1 ? arg : arg.slice(0, equals);
    if (name === "--help" || name === "-h") return { state: "help" };
    if (isFlag(name)) {
      flags.add(FLAGS[name]);
    } else if (isValue(name)) {
      const value = equals === -1 ? left.shift() : arg.slice(equals + 1);
      if (value === undefined) return bad(name + " takes a value");
      if (name === "--port" && !isPort(Number(value))) return { state: "bad", message: "--port takes a port number" };
      if (name === "--origin") origins.push(value);
      else values.set(VALUES[name], value);
    } else if (arg.startsWith("-")) {
      return bad("unknown option " + arg);
    } else if (target === null) {
      target = arg;
    } else {
      return bad("add takes one target, and it was given two: " + target + " and " + arg);
    }
  }
  if (target === null) return bad("add needs something to add the library to.");
  const review = values.get("review") ?? null;
  const session = values.get("session") ?? null;
  const port = values.get("port");
  if (review !== null && !isSafeId(review)) return bad("--review must be a review id: " + String(SAFE_ID));
  if (session !== null && !isSafeId(session)) return bad("--session must be an agent session id: " + String(SAFE_ID));
  if (flags.has("adopt") && (review === null || session === null)) {
    return bad("--adopt takes a review from before sessions into --session; it needs --review and --session.");
  }
  if (review !== null && flags.has("isNew")) return { state: "bad", message: REVIEW_OR_NEW };
  return {
    state: "ok",
    options: {
      target,
      isNew: flags.has("isNew"),
      adopt: flags.has("adopt"),
      remove: flags.has("remove"),
      only: flags.has("only"),
      origins,
      source: values.get("source") ?? null,
      review,
      session,
      port: port === undefined ? null : Number(port),
      stateDir: values.get("stateDir") ?? null
    }
  };
}
