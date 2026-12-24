/*
 * read-when: Changing the options of lahe review or lahe write.
 */

import { parseAdd, USAGE as ADD_USAGE } from "../add/add-options.ts";
import type { AddOptions } from "../add/add-options.ts";

export interface ReviewOptions extends AddOptions {
  readonly name: string | null;
  readonly newSession: boolean;
}
export type ParsedReview =
  | { readonly state: "ok"; readonly options: ReviewOptions }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };
export type ParsedWrite =
  | { readonly state: "ok"; readonly target: string; readonly rest: readonly string[] }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const REVIEW_USAGE: string = [
  "usage: lahe review <file-or-directory> [--session <id>] [--new-session] [--name <name>] [add options]",
  "       lahe review retire <review-id> --session <id>",
  "",
  "Starts a new agent session for a new target, or infers the existing target's session.",
  "Markdown is rendered in the St. Clair AI document style with local Mermaid diagrams.",
  "A folder of HTML pages is served whole: one review, and every page in it carries",
  "the rail, including pages written after the review was opened.",
  "Use the printed session id for later documents and the status monitor.",
  "--new-session deliberately starts a separate session and review.",
  "--name records the human's name for this agent session (what your host calls it,",
  "for example after /rename), so the reviewer's rail can say which agent to check.",
  "",
  "One review per file: a file that already has a review opens that review. In another",
  "session's review, the command says whose it is and makes no second one.",
  "retire ends one of your own session's reviews on purpose, so the file can get a new one."
].join("\n");

export const REVIEW_HELP: string = REVIEW_USAGE + "\n\n" + ADD_USAGE;

export const WRITE_USAGE: string = [
  "usage: lahe write <file.md> [--session <id>] [--name <name>] [--state-dir <path>] [--port <n>]",
  "",
  "Opens a Markdown file for writing notes on a blank page: creates it when it does not",
  "exist (its folder must), or opens it as it is. The reviewer types on the page and the",
  "agent places the words in the file. Prints what lahe review prints: one URL, and the",
  "wake, monitor, drain, and close commands.",
  "",
  "  --session <id>  add this page to an existing agent session. It still gets its own",
  "                  server, which serves this one page and nothing else in its folder",
  "  --name <name>   the human's name for this agent session, as lahe review takes it",
  "",
  "Refused: a name that is not .md or .markdown, a missing folder, a directory, any",
  "symlink, and a file with more than one hard link. An existing file is never overwritten."
].join("\n");

const WRITE_VALUES: readonly string[] = ["--session", "--name", "--state-dir", "--port"];

function isHelp(arg: string): boolean {
  return arg === "--help" || arg === "-h";
}

export function parseReview(argv: readonly string[]): ParsedReview {
  if (argv.some(isHelp)) return { state: "help" };
  const left = argv.filter((arg) => arg !== "--new-session");
  const forAdd: string[] = [];
  let name: string | null = null;
  for (let arg = left.shift(); arg !== undefined; arg = left.shift()) {
    if (arg !== "--name") {
      forAdd.push(arg);
      continue;
    }
    const value = left.shift();
    if (value === undefined) return { state: "bad", message: "--name needs a value" };
    name = value;
  }
  const parsed = parseAdd(forAdd);
  if (parsed.state !== "ok") return parsed;
  return { state: "ok", options: { ...parsed.options, name, newSession: argv.includes("--new-session") } };
}

export function parseWrite(argv: readonly string[]): ParsedWrite {
  const rest: string[] = [];
  const left = [...argv];
  let target: string | null = null;
  let help = false;
  const bad = (message: string): ParsedWrite => (help ? { state: "help" } : { state: "bad", message: message + "\n\n" + WRITE_USAGE });
  for (let arg = left.shift(); arg !== undefined; arg = left.shift()) {
    if (isHelp(arg)) {
      help = true;
    } else if (WRITE_VALUES.includes(arg)) {
      const value = left.shift();
      if (value === undefined) return bad(arg + " needs a value");
      rest.push(arg, value);
    } else if (arg.startsWith("--")) {
      return bad("unknown option " + JSON.stringify(arg));
    } else if (target === null) {
      target = arg;
    } else {
      return bad("one file at a time; got " + JSON.stringify(target) + " and " + JSON.stringify(arg));
    }
  }
  if (help || target === null || target === "") return bad("name the Markdown file to write in");
  return { state: "ok", target, rest };
}
