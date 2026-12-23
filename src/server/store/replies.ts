/*
 * read-when: Changing what one reply line does to an item, or when an agent's answer is refused, repeated or lost.
 */

import crypto from "node:crypto";
import { EVENT, newEvent } from "../../contract/events.ts";
import type { NewEventInput } from "../../contract/events.ts";
import type { Item, ItemState } from "../../contract/record.ts";
import { STATE } from "../../contract/record.ts";
import { REPLY_STATUS, parseReplyLine } from "../../contract/replies.ts";
import type { Reply } from "../../contract/replies.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { isClosedByReviewer, isDraft } from "../../domain/item-status.ts";
import { applyReply } from "../../domain/lifecycle.ts";
import type { ReplyDecision } from "../../domain/lifecycle.ts";
import type { EventLog } from "./event-log.ts";
import { discover, readFrom } from "./reply-files.ts";
import type { IgnoredFile, ReplyFile } from "./reply-files.ts";
import { itemsFrom } from "./review-fold.ts";
import { assertSafeReviewId } from "./state-dir.ts";

export type PageShows = (reviewId: string, item: Item) => boolean | null;

export interface AcceptedReply {
  readonly accepted: true;
  readonly item: string;
  readonly state: ItemState;
  readonly file: string;
  readonly reply: Reply;
  readonly refusal: null;
  readonly not_on_page: boolean;
}

export interface RefusedReply {
  readonly accepted: false;
  readonly item: string;
  readonly state: ItemState | null;
  readonly file: string;
  readonly reply: Reply;
  readonly refusal: string;
  readonly not_on_page: false;
}

export interface RejectedLine {
  readonly file: string;
  readonly line: number;
  readonly reason: string;
}

export interface FoldSummary {
  readonly accepted: readonly AcceptedReply[];
  readonly refused: readonly RefusedReply[];
  readonly rejected: readonly RejectedLine[];
  readonly ignoredFiles: readonly IgnoredFile[];
  readonly refolded: boolean;
  readonly files: number;
  readonly pending: { readonly ready: Promise<void> } | null;
}

export interface HeldReply {
  readonly item: string;
  readonly rev: number;
}

export interface ReplyFolder {
  fold(reviewId: string): FoldSummary;
  held(reviewId: string): readonly HeldReply[];
}

export interface ReplyFolderOptions {
  readonly dir: string;
  readonly log: EventLog;
  readonly items?: ((reviewId: string) => readonly Item[]) | undefined;
  readonly pageShows?: PageShows | undefined;
}

interface FileState {
  offset: number;
  line: number;
  waiting: readonly string[];
  seenBefore: number;
  tried: boolean;
  readonly copies: Map<string, number>;
}

interface ReviewState {
  readonly files: Map<string, FileState>;
  readonly toldIgnored: Set<string>;
}

interface Line {
  readonly review: SafeId;
  readonly file: string;
  readonly number: number;
  readonly text: string;
  readonly id: string;
  readonly repeat: boolean;
  readonly seenBefore: boolean;
}

interface Summary {
  readonly accepted: AcceptedReply[];
  readonly refused: RefusedReply[];
  readonly rejected: RejectedLine[];
}

const SEPARATOR = "\u001f";

function idFrom(prefix: string, parts: readonly string[]): string {
  return prefix + crypto.createHash("sha256").update(parts.join(SEPARATOR), "utf8").digest("hex").slice(0, 24);
}

export function foldEventId(reviewId: string, file: string, line: string, time?: number): string {
  const copy = time !== undefined && time > 1 ? [String(time)] : [];
  return idFrom("rply_", [reviewId, file, line, ...copy]);
}

function pendingOf(error: unknown): { readonly ready: Promise<void> } | null {
  if (!(error instanceof Error) || !("pending" in error) || error.pending !== true) return null;
  return "ready" in error && error.ready instanceof Promise ? { ready: error.ready.then(() => undefined) } : null;
}

function answerOf(reply: object): string {
  const named = new Map<string, unknown>(Object.entries(reply));
  const fields = ["status", "agent", "reason", "text", "files", "user_needs_to_see_reply", "proofread", "suggestions"];
  return JSON.stringify(fields.map((field) => named.get(field) ?? null));
}

function carried(reply: Reply): Record<string, unknown> {
  return {
    status: reply.status,
    agent: reply.agent,
    reason: reply.reason,
    text: reply.text,
    files: reply.files,
    user_needs_to_see_reply: reply.user_needs_to_see_reply,
    ...(reply.proofread === true
      ? { proofread: true, suggestions: reply.suggestions.map(({ block, from, to }) => ({ block, from, to })) }
      : {})
  };
}

function judgedAs(item: Item, reply: Reply): Item {
  const rival = !isClosedByReviewer(item) && !isDraft(item) && !!item.reply && item.rev === reply.rev;
  return rival ? { ...item, state: STATE.READY } : item;
}

export function createReplyFolder(options: ReplyFolderOptions): ReplyFolder {
  if (!options.dir) throw new Error("createReplyFolder: dir is required");
  const { dir, log, pageShows } = options;
  const readItems = options.items ?? ((reviewId: string): readonly Item[] => itemsFrom(log.read(reviewId)));
  const reviews = new Map<string, ReviewState>();

  function stateFor(reviewId: string): ReviewState {
    let state = reviews.get(reviewId);
    if (state === undefined) {
      state = { files: new Map(), toldIgnored: new Set() };
      reviews.set(reviewId, state);
    }
    return state;
  }

  function fileState(state: ReviewState, file: string): FileState {
    let held = state.files.get(file);
    if (held === undefined) {
      held = { offset: 0, line: 0, waiting: [], seenBefore: 0, tried: false, copies: new Map() };
      state.files.set(file, held);
    }
    return held;
  }

  function append(line: Line, input: Omit<NewEventInput, "review">): void {
    log.append(line.review, [newEvent({ ...input, review: line.review })]);
  }

  function reject(line: Line, reason: string, summary: Summary): void {
    const id = idFrom("rjct_", [line.review, line.file, String(line.number), line.text]);
    if (log.has(line.review, id)) return;
    append(line, {
      event: EVENT.REPLY_REJECTED,
      event_id: id,
      payload: { file: line.file, line: line.number, reason, code: "REPLY_LINE_MALFORMED" }
    });
    log.helperLog(
      "review " + line.review + ": skipped a malformed reply line, " + line.file + " line " + String(line.number) + ": " + reason
    );
    summary.rejected.push({ file: line.file, line: line.number, reason });
  }

  function record(line: Line, reply: Reply, outcome: AcceptedReply | RefusedReply): void {
    append(line, {
      event: EVENT.REPLY_FOLDED,
      event_id: line.id,
      item: reply.item,
      rev: reply.rev,
      payload: {
        accepted: outcome.accepted,
        state: outcome.state,
        refusal: outcome.refusal,
        handled_not_on_page: outcome.not_on_page,
        file: line.file,
        reply: carried(reply)
      }
    });
  }

  function shows(reviewId: string, item: Item, reply: Reply): boolean | null {
    if (pageShows === undefined || reply.status !== REPLY_STATUS.HANDLED || isClosedByReviewer(item)) return null;
    try {
      return pageShows(reviewId, item);
    } catch (error) {
      if (pendingOf(error) !== null) throw error;
      const why = error instanceof Error ? error.message : String(error);
      log.helperLog("review " + reviewId + ": the handled check threw and was ignored for item " + item.id + ": " + why);
      return null;
    }
  }

  function decide(reviewId: string, item: Item, reply: Reply): ReplyDecision {
    const seen = shows(reviewId, item, reply);
    return applyReply(judgedAs(item, reply), {
      rev: reply.rev,
      status: reply.status,
      ...(seen === false ? { page_shows_change: false } : {})
    });
  }

  function answer(line: Line, reply: Reply, summary: Summary): void {
    const item = readItems(line.review).find((one) => one.id === reply.item);
    const same = item?.reply ? answerOf(item.reply) === answerOf(carried(reply)) : false;
    const held = item?.handled_not_on_page === true;
    if (line.repeat && (item === undefined || (same && !held) || (line.seenBefore && !(same && held)))) return;

    const decision: ReplyDecision | null = item === undefined ? null : decide(line.review, item, reply);
    const notOnPage = decision !== null && "not_on_page" in decision;
    if (line.repeat && (decision?.accepted !== true || (same && notOnPage))) return;

    const common = { item: reply.item, file: line.file, reply };
    const outcome: AcceptedReply | RefusedReply =
      decision?.accepted === true
        ? { ...common, accepted: true, state: decision.state, refusal: null, not_on_page: notOnPage }
        : {
            ...common,
            accepted: false,
            state: decision?.state ?? null,
            refusal: decision?.refusal ?? "no item " + JSON.stringify(reply.item) + " in this review",
            not_on_page: false
          };
    if (notOnPage) {
      log.helperLog(
        "review " + line.review + ": item " + reply.item +
          " was answered handled, but the built page does not show its text, so it stays open"
      );
    }
    record(line, reply, outcome);
    if (outcome.accepted) summary.accepted.push(outcome);
    else summary.refused.push(outcome);
  }

  function foldLine(line: Line, agent: SafeId | null, summary: Summary): void {
    if (log.has(line.review, line.id)) return;
    const parsed = parseReplyLine(line.text, { filenameAgent: agent });
    if (parsed.ok) answer(line, parsed.reply, summary);
    else reject(line, parsed.reason, summary);
  }

  function foldFile(
    reviewId: SafeId,
    entry: ReplyFile,
    held: FileState,
    summary: Summary
  ): { readonly refolded: boolean; readonly pending: FoldSummary["pending"] } {
    const read = readFrom(entry.path, held.offset);
    if (read.refolded) {
      held.copies.clear();
      held.line = 0;
      held.waiting = [];
      held.seenBefore = 0;
    }
    const lines = [...held.waiting, ...read.lines].map((text) => ({
      text,
      first: text.trim() === "" ? null : foldEventId(reviewId, entry.file, text)
    }));
    const readBefore =
      (read.refolded || !held.tried) && lines.some(({ first }) => first !== null && log.has(reviewId, first));
    const history = readBefore ? lines.length : held.seenBefore;
    held.tried = true;

    const added = new Map<string, number>();
    let pending: FoldSummary["pending"] = null;
    let done = 0;
    for (const { text, first } of lines) {
      if (first !== null) {
        const time = (held.copies.get(first) ?? 0) + (added.get(first) ?? 0) + 1;
        const line: Line = {
          review: reviewId,
          file: entry.file,
          number: held.line + done + 1,
          text,
          id: time === 1 ? first : foldEventId(reviewId, entry.file, text, time),
          repeat: time > 1,
          seenBefore: done < history
        };
        try {
          foldLine(line, entry.agent, summary);
        } catch (error) {
          pending = pendingOf(error);
          if (pending === null) throw error;
          break;
        }
        added.set(first, (added.get(first) ?? 0) + 1);
      }
      done += 1;
    }

    for (const [id, count] of added) held.copies.set(id, (held.copies.get(id) ?? 0) + count);
    held.offset = read.offset;
    held.line += done;
    held.waiting = lines.slice(done).map(({ text }) => text);
    held.seenBefore = Math.max(0, history - done);
    return { refolded: read.refolded, pending };
  }

  return {
    fold(reviewId) {
      const review = assertSafeReviewId(reviewId);
      const found = discover(dir, review);
      const state = stateFor(review);
      for (const entry of found.ignored) {
        if (state.toldIgnored.has(entry.file)) continue;
        state.toldIgnored.add(entry.file);
        log.helperLog("review " + review + ": ignoring reply file " + JSON.stringify(entry.file) + " (" + entry.reason + ")");
      }
      const summary: Summary = { accepted: [], refused: [], rejected: [] };
      let refolded = false;
      let pending: FoldSummary["pending"] = null;
      for (const entry of found.files) {
        const one = foldFile(review, entry, fileState(state, entry.file), summary);
        refolded ||= one.refolded;
        pending = one.pending ?? pending;
      }
      return { ...summary, ignoredFiles: found.ignored, refolded, files: found.files.length, pending };
    },
    held(reviewId) {
      const files = [...(reviews.get(reviewId)?.files.values() ?? [])];
      return files.flatMap((file) =>
        file.waiting.flatMap((text) => {
          const parsed = text.trim() === "" ? null : parseReplyLine(text);
          return parsed?.ok === true ? [{ item: parsed.reply.item, rev: parsed.reply.rev }] : [];
        })
      );
    }
  };
}
