/*
 * read-when: Changing follow-up, reopen, or how an answered turn becomes history.
 */

import { STATE } from "../contract/record.ts";
import type { ArchivedReply, FoldedReply, Item, ThreadRound } from "../contract/record.ts";
import { bumpRev } from "./item-revisions.ts";
import { toolRoundOf } from "./tool-round.ts";
import { isList, listOf, stringOrNull } from "./values.ts";

export interface NextTurn {
  readonly note?: string | null | undefined;
  readonly change?: string | null | undefined;
}

type Threaded = { readonly thread?: readonly ThreadRound[] | null | undefined } | null | undefined;

export function threadOf(item: Threaded): readonly ThreadRound[] {
  return listOf(item?.thread);
}

function timeOf(round: Partial<ThreadRound> | null): number {
  return Date.parse(round?.reviewer?.at || round?.agent?.at || "");
}

export function chronologicalThread(item: Threaded): ThreadRound[] {
  return threadOf(item)
    .map((round, index) => ({ round, index, time: timeOf(round) }))
    .sort((a, b) => {
      const aKnown = Number.isFinite(a.time);
      const bKnown = Number.isFinite(b.time);
      if (aKnown && bKnown && a.time !== b.time) return a.time - b.time;
      if (aKnown !== bKnown) return aKnown ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.round);
}

function archive(reply: FoldedReply | ArchivedReply, withPrevious: boolean): ArchivedReply {
  return {
    status: reply.status || null,
    agent: reply.agent || null,
    reason: reply.reason || null,
    text: reply.text || null,
    files: [...listOf(reply.files)],
    at: reply.at || null,
    ...(reply.proofread === true
      ? {
          proofread: true,
          suggestions: listOf(reply.suggestions).map((fix) => ({
            block: fix.block,
            from: fix.from,
            to: fix.to
          }))
        }
      : {}),
    ...(withPrevious && isList(reply.previous) ? { previous: reply.previous.map((earlier) => archive(earlier, true)) } : {})
  };
}

export function retainReplies(item: Pick<Item, "reply">, reply: FoldedReply): FoldedReply {
  const prior = item.reply;
  if (!prior) return { ...reply };
  const earlier = archive(prior, false);
  if (JSON.stringify(earlier) === JSON.stringify(archive(reply, true))) return prior;
  return { ...reply, previous: [...(prior.previous ?? []), earlier] };
}

export function completedRound(item: Item): ThreadRound {
  if (!item.reply) {
    throw new Error("completedRound: an item needs an agent reply before it can be archived");
  }
  const tool = toolRoundOf(item);
  return {
    rev: item.rev,
    reviewer: {
      note: stringOrNull(item.note),
      change: stringOrNull(item.change),
      at: item.updated_at || item.created_at || null
    },
    agent: archive(item.reply, true),
    ...(tool === null ? {} : { tool })
  };
}

export function continueThread(item: Item, nextTurn: NextTurn = {}): Item {
  const history = chronologicalThread(item);
  history.push(completedRound(item));
  const next = bumpRev(item, {
    note: stringOrNull(nextTurn.note),
    change: stringOrNull(nextTurn.change),
    thread: history
  });
  next.state = STATE.READY;
  next.reply = null;
  return next;
}

export function continueOnto(item: Item, base: Item, nextTurn: NextTurn = {}): Item {
  const change = stringOrNull(nextTurn.change) ?? stringOrNull(item.change);
  if (base === item) return continueThread(item, { note: nextTurn.note, change });
  const next: Item = { ...base };
  next.thread = [...chronologicalThread(item), completedRound(item)];
  next.note = stringOrNull(nextTurn.note);
  if (typeof base.change !== "string") next.change = change;
  next.state = STATE.READY;
  next.reply = null;
  return next;
}

export function followUp(item: Item, text: string): Item {
  const note = stringOrNull(text) ?? "";
  if (note.trim() === "") return item;
  return continueThread(item, { note, change: item.change });
}

export function reopenIssue(item: Item): Item {
  return continueThread(item, { note: item.note, change: item.change });
}
