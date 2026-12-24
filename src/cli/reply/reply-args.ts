/*
 * read-when: Changing the options of lahe reply.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { REPLY_STATUS, REPLY_STATUSES } from "../../contract/replies.ts";
import type { ReplyStatus, Suggestion } from "../../contract/replies.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";

export interface ReplyDraft {
  readonly item: SafeId;
  readonly rev: number;
  readonly status: ReplyStatus;
  readonly text: string | null;
  readonly reason: string | null;
  readonly files: readonly string[];
  readonly needsSee: boolean;
  readonly proofread: boolean;
  readonly suggestions: readonly Suggestion[];
}
export interface ReplyWhere {
  readonly review: SafeId;
  readonly agent: SafeId | null;
  readonly session: SafeId | null;
  readonly stateDir: string | null;
}
export type ReplyArgs =
  | { readonly kind: "one"; readonly where: ReplyWhere; readonly draft: ReplyDraft }
  | { readonly kind: "batch"; readonly where: ReplyWhere };
export type ParsedReply =
  | { readonly state: "ok"; readonly args: ReplyArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string = [
  "usage: lahe reply --review <id> --item <item-id> --rev <n> --status handled|not_handled|question",
  "                  [--text <words>] [--reason <words>] [--file <path>]... [--needs-see]",
  "                  [--agent <name>] [--session <agent-session-id>] [--state-dir <path>]",
  "                  [--proofread [--suggest <block> <from> <to>]...]",
  "       lahe reply --review <id> --batch [--agent <name>] [--session <agent-session-id>] [--state-dir <path>]",
  "",
  "Appends one correctly encoded reply line to your reply file in the review folder.",
  "Newlines and quotes in --text and --reason are encoded for you; never hand-write the JSON.",
  "",
  "  --review <id>    the review the item belongs to",
  "  --item <id>      the item id, as review.json or lahe status prints it",
  "  --rev <n>        the item's rev, as review.json or lahe status prints it",
  "  --status <s>     handled (you made the change), not_handled (--reason says why),",
  "                   question (--text asks it)",
  "  --text <words>   what you want to say. `-` reads it from stdin, and stdin is also",
  "                   read when it is a pipe and --text and --reason are both absent",
  "  --reason <words> why an item was not handled, naming what you checked and what you",
  "                   found. Required for not_handled, and blank does not count.",
  "                   `-` reads it from stdin",
  "  --file <path>    a file you changed. Repeat the flag for each one",
  "  --needs-see      the reviewer should read this reply. Needs --text or --reason",
  "  --agent <name>   the kind of agent you are (claude, codex). It goes on the card and names replies-<name>.jsonl",
  "  --session <id>   your agent session, stamped as activity so the reviewer's rail",
  "                   says an agent is working without waiting for the next fold",
  "  --state-dir <p>  where the helper keeps its data, the same flag every command takes",
  "  --proofread      this question is a proofread of an item carrying proofread: true.",
  "                   Place the words as written first. Question replies only",
  "  --suggest <block> <from> <to>",
  "                   one fix: in new_blocks[<block>], change <from> to <to>. Repeat it.",
  "                   <from> must be in that block's words exactly once. Needs --proofread",
  "  --batch          answer many items in one run. Reads a JSON array from stdin, one entry per",
  "                   item: {\"item\":\"...\",\"rev\":1,\"status\":\"handled\",\"text\":\"...\"}. An entry also",
  "                   takes reason, files (a list), needs_see, proofread, and suggest (a list of",
  "                   [block, from, to]). Each entry is checked like the single form. If any",
  "                   entry fails, nothing is written. Prints one result line per entry.",
  "                   It refuses --item, --rev, --status, --text, --reason, --file,",
  "                   --needs-see, --proofread and --suggest",
  "",
  "Exit codes: " + String(CLI_EXIT.OK) + " written, " + String(CLI_EXIT.HELPER_UNREACHABLE) + " the state directory is unusable, " + String(CLI_EXIT.UNKNOWN_REVIEW) + " unknown review, " + String(CLI_EXIT.BAD_USAGE) + " bad usage."
].join("\n");

const VALUE_OPTIONS = {
  "--review": "review",
  "--item": "item",
  "--rev": "rev",
  "--status": "status",
  "--text": "text",
  "--reason": "reason",
  "--file": "file",
  "--agent": "agent",
  "--session": "session",
  "--state-dir": "stateDir"
} as const;
const OF_ANY_FORM: readonly string[] = ["--review", "--agent", "--session", "--state-dir"];

type ValueOption = keyof typeof VALUE_OPTIONS;
type ValueName = (typeof VALUE_OPTIONS)[ValueOption];

interface Given {
  readonly values: Partial<Record<ValueName, string>>;
  readonly files: string[];
  readonly suggestions: Suggestion[];
  needsSee: boolean;
  proofread: boolean;
  batch: boolean;
  ofOneReply: string | null;
}

function isValueOption(option: string): option is ValueOption {
  return Object.hasOwn(VALUE_OPTIONS, option);
}

function bad(message: string): ParsedReply {
  return { state: "bad", message };
}

function read(argv: readonly string[], given: Given): ParsedReply | null {
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const option = argv[i] ?? "";
    let wrong: string | null = null;
    if (option === "--help" || option === "-h") {
      help = true;
      continue;
    }
    if (option === "--batch") {
      given.batch = true;
      continue;
    }
    if (option === "--needs-see") given.needsSee = true;
    else if (option === "--proofread") given.proofread = true;
    else if (option === "--suggest") {
      const [block, from, to] = argv.slice(i + 1, i + 4);
      if (block === undefined || from === undefined || to === undefined) {
        wrong = "--suggest needs three values: <block> <from> <to>";
      } else if (!/^\d+$/.test(block.trim())) {
        wrong = "--suggest <block> must be a whole number from 0 (the index in new_blocks), got " + JSON.stringify(block);
      } else {
        given.suggestions.push({ block: Number(block.trim()), from, to });
      }
      i += 3;
    } else if (isValueOption(option)) {
      const value = argv[i + 1];
      if (value === undefined) wrong = option + " needs a value";
      else if (option === "--file") given.files.push(value);
      else given.values[VALUE_OPTIONS[option]] = value;
      i += 1;
    } else wrong = "unknown option " + JSON.stringify(option);
    if (wrong !== null) return help ? { state: "help" } : bad(wrong);
    if (!OF_ANY_FORM.includes(option)) given.ofOneReply ??= option;
  }
  return help ? { state: "help" } : null;
}

export function proofreadRule(draft: Pick<ReplyDraft, "status" | "proofread" | "suggestions">): string | null {
  if (draft.suggestions.length > 0 && !draft.proofread) {
    return "--suggest needs --proofread: suggestions belong on a proofreading question";
  }
  if (draft.proofread && draft.status !== REPLY_STATUS.QUESTION) {
    return "--proofread and --suggest belong on a --status question reply only";
  }
  return draft.suggestions.some(({ from }) => from === "") ? "--suggest <from> must not be empty" : null;
}

export function replyStatus(value: unknown): ReplyStatus | null {
  return REPLY_STATUSES.find((status) => status === value) ?? null;
}

export function parseReply(argv: readonly string[]): ParsedReply {
  const given: Given = {
    values: {},
    files: [],
    suggestions: [],
    needsSee: false,
    proofread: false,
    batch: false,
    ofOneReply: null
  };
  const ended = read(argv, given);
  if (ended !== null) return ended;
  const { review, item, rev, status, agent, session } = given.values;
  if (given.batch && given.ofOneReply !== null) {
    return bad("--batch takes its replies as a JSON array on stdin, so it cannot be combined with " + given.ofOneReply);
  }
  if (!review) return bad("--review is required");
  if (!isSafeId(review)) return bad("--review must be a safe id: " + String(SAFE_ID));

  let draft: ReplyDraft | null = null;
  if (!given.batch) {
    if (!item) return bad("--item is required");
    if (!isSafeId(item)) return bad("--item must be an item id as review.json prints it: " + String(SAFE_ID));
    if (rev === undefined) return bad("--rev is required; it is the item's rev, as review.json prints it");
    if (!/^-?\d+$/.test(rev.trim()) || !Number.isInteger(Number(rev))) {
      return bad("--rev must be an integer, got " + JSON.stringify(rev));
    }
    if (!status) return bad("--status is required");
    const known = replyStatus(status);
    if (known === null) return bad("--status must be one of " + REPLY_STATUSES.join(", ") + ", got " + JSON.stringify(status));
    draft = {
      item,
      rev: Number(rev),
      status: known,
      text: given.values.text ?? null,
      reason: given.values.reason ?? null,
      files: given.files,
      needsSee: given.needsSee,
      proofread: given.proofread,
      suggestions: given.suggestions
    };
  }
  if (agent !== undefined && !isSafeId(agent)) return bad("--agent names a file too, so it must be a safe id: " + String(SAFE_ID));
  if (session !== undefined && !isSafeId(session)) return bad("--session must be a safe id: " + String(SAFE_ID));
  const where: ReplyWhere = { review, agent: agent ?? null, session: session ?? null, stateDir: given.values.stateDir ?? null };
  if (draft === null) return { state: "ok", args: { kind: "batch", where } };
  if (draft.files.some((file) => file.trim() === "")) return bad("--file needs a path");
  const broken = proofreadRule(draft);
  return broken === null ? { state: "ok", args: { kind: "one", where, draft } } : bad(broken);
}
