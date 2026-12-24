/*
 * read-when: Changing the order in which lahe reply checks, writes and prints, what it reads from stdin, or its exit codes.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import type { CliExitCode } from "../../contract/agent-commands.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { reviewsRoot } from "../../server/store/state-dir.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { RunOptions, Streams } from "../server/command.ts";
import { parseReply, USAGE } from "./reply-args.ts";
import type { ReplyDraft, ReplyWhere } from "./reply-args.ts";
import { entryName, parseBatch } from "./reply-batch.ts";
import { draftProblem, proofreadProblem } from "./reply-rules.ts";
import { whyNoReview, writeReplies } from "./write-replies.ts";

export interface ReplyOptions extends RunOptions {
  readonly stdin?: string | undefined;
  readonly stdinIsTty?: boolean | undefined;
}

type Checked = { readonly drafts: readonly ReplyDraft[] } | { readonly why: string };

function readStdin(options: ReplyOptions): string {
  if (options.stdin !== undefined) return options.stdin;
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function fromStdin(draft: ReplyDraft, options: ReplyOptions): ReplyDraft | string {
  const isTty = options.stdinIsTty ?? process.stdin.isTTY;
  const read = (): string => readStdin(options).replace(/\r?\n$/, "");
  let { text, reason } = draft;
  if (text === "-") {
    text = read();
    if (text === "") return "--text - read nothing from stdin";
  }
  if (reason === "-") {
    reason = read();
    if (reason === "") return "--reason - read nothing from stdin";
  }
  if (text === null && reason === null && !isTty) text = read() || null;
  return { ...draft, text, reason };
}

function stamp(dir: string, session: string): void {
  try {
    createStore({ dir }).touchActivity(session);
  } catch {
    return;
  }
}

function finish(where: ReplyWhere, options: ReplyOptions, streams: Streams, isBatch: boolean, check: (dir: string) => Checked): CliExitCode {
  const say = (line: string): void => {
    streams.err("lahe reply: " + line + "\n");
  };
  const folder = stateDirFrom(where.stateDir, options);
  if (!folder.ok) {
    say(folder.why);
    return CLI_EXIT.HELPER_UNREACHABLE;
  }
  const { dir } = folder;
  const missing = whyNoReview(dir, where.review);
  if (missing?.state === "unknown-review") {
    say("no review " + JSON.stringify(where.review) + " in " + reviewsRoot(dir));
    return CLI_EXIT.UNKNOWN_REVIEW;
  }
  const checked = missing === null ? check(dir) : { why: missing.why };
  if ("why" in checked) {
    say(checked.why);
    return CLI_EXIT.BAD_USAGE;
  }
  const written = writeReplies(dir, where, checked.drafts);
  if (written.state === "failed") {
    say(written.why);
    return CLI_EXIT.BAD_USAGE;
  }
  written.warnings.forEach((warning, index) => {
    if (warning === null) return;
    say("warning: " + (isBatch ? entryName(checked.drafts[index]?.item, index) + ": " : "") + warning);
  });
  if (where.session !== null) stamp(dir, where.session);
  streams.out(checked.drafts.map(({ item, status }) => JSON.stringify({ item, status }) + "\n").join(""));
  return CLI_EXIT.OK;
}

function proofreads(dir: string, where: ReplyWhere, draft: ReplyDraft): string | null {
  return draft.proofread ? proofreadProblem(dir, where.review, draft) : null;
}

function runBatch(where: ReplyWhere, options: ReplyOptions, streams: Streams): CliExitCode {
  if (options.stdin === undefined && (options.stdinIsTty ?? process.stdin.isTTY)) {
    streams.err("lahe reply: --batch reads a JSON array of replies from stdin, and stdin is a terminal\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const text = readStdin(options);
  return finish(where, options, streams, true, (dir) => {
    const batch = parseBatch(text, (draft) => draftProblem(draft) ?? proofreads(dir, where, draft));
    return batch.state === "ok" ? batch : { why: "nothing written. " + batch.why };
  });
}

function runOne(where: ReplyWhere, given: ReplyDraft, options: ReplyOptions, streams: Streams): CliExitCode {
  const draft = fromStdin(given, options);
  const problem = typeof draft === "string" ? draft : draftProblem(draft);
  if (typeof draft === "string" || problem !== null) {
    streams.err("lahe reply: " + String(problem) + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  return finish(where, options, streams, false, (dir) => {
    const why = proofreads(dir, where, draft);
    return why === null ? { drafts: [draft] } : { why };
  });
}

export function runReply(argv: readonly string[], options: ReplyOptions = {}): Promise<CliExitCode> {
  const streams = streamsOf(options);
  const parsed = parseReply(argv);
  if (parsed.state === "help") {
    streams.out(USAGE + "\n");
    return Promise.resolve(CLI_EXIT.OK);
  }
  if (parsed.state === "bad") {
    streams.err("lahe reply: " + parsed.message + "\n\n" + USAGE + "\n");
    return Promise.resolve(CLI_EXIT.BAD_USAGE);
  }
  const { args } = parsed;
  return Promise.resolve(
    args.kind === "batch" ? runBatch(args.where, options, streams) : runOne(args.where, args.draft, options, streams)
  );
}
