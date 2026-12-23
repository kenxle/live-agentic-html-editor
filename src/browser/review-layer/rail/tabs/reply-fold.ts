/*
 * read-when: An answer is applied to the wrong revision, applied twice, or not at all.
 */

import { STATE } from "../../../../contract/record.ts";
import type { ArchivedReply, FoldedReply, Item } from "../../../../contract/record.ts";
import { isClosedByReviewer, isDraft } from "../../../../domain/item-status.ts";
import { replyApplies } from "../../../../domain/lifecycle.ts";
import { retainReplies, threadOf } from "../../../../domain/thread.ts";
import type { FoldedEvent } from "./reply-events.ts";

export type Fold =
  | { readonly kind: "nothing" }
  | { readonly kind: "wait" }
  | { readonly kind: "stale" }
  | { readonly kind: "folded"; readonly next: Item };

const NOTHING: Fold = { kind: "nothing" };

function isKnown(item: Item, event: FoldedEvent): boolean {
  return threadOf(item).some(
    (round) =>
      round.rev === event.rev &&
      [round.agent, ...(round.agent.previous ?? [])].some((reply) => reply.at === event.reply.at)
  );
}

function isSameAnswer(earlier: ArchivedReply, reply: FoldedReply): boolean {
  return (
    earlier.at !== null && earlier.at === reply.at && earlier.status === reply.status &&
    earlier.text === reply.text && earlier.reason === reply.reason
  );
}

export function foldReply(item: Item, event: FoldedEvent): Fold {
  if (isClosedByReviewer(item)) return NOTHING;
  if (!event.accepted || !replyApplies(item, event.rev)) {
    const waiting = item.state !== STATE.HANDLED && !item.reply;
    return waiting && !isKnown(item, event) ? { kind: "stale" } : NOTHING;
  }
  if (isDraft(item)) return { kind: "wait" };
  const held = item.reply;
  if (held?.at && event.reply.at && event.reply.at < held.at) return NOTHING;
  if (held?.previous?.some((earlier) => isSameAnswer(earlier, event.reply))) return NOTHING;
  const next: Item = {
    ...item,
    state: event.state ?? item.state,
    reply: retainReplies(item, event.reply),
    handled_not_on_page: event.notOnPage
  };
  delete next.closed_by;
  delete next.closed_at;
  if (next.state === STATE.HANDLED && next.region.lost) next.region = { ...next.region, lost: null };
  const same =
    next.reply === held && next.state === item.state && next.region === item.region &&
    next.handled_not_on_page === item.handled_not_on_page && item.closed_by === undefined && item.closed_at === undefined;
  return same ? NOTHING : { kind: "folded", next };
}
