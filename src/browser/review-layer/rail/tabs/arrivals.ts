/*
 * read-when: An answer that arrived is lost, waits for ever, or outlives its page.
 */

import { ANCHOR_FAILURE_CODES, failure } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { STATE } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { needsToSeeReply, replyStamp } from "../../../../domain/reply-unread.ts";
import { toolRoundOf } from "../../../../domain/tool-round.ts";
import type { DoneCards } from "./done-cards.ts";
import type { Applied, DoneRail, DoneStore } from "./done-types.ts";
import type { ReadMarkBook } from "./read-marks.ts";
import { createRecordKeeper } from "./record-keeper.ts";
import type { RecordKeeper } from "./record-keeper.ts";
import { readPolledEvent } from "./reply-events.ts";
import type { FoldedEvent, PolledEvent } from "./reply-events.ts";
import { foldReply } from "./reply-fold.ts";
import type { Fold } from "./reply-fold.ts";
import { agentName, noticeOf, staleNotice } from "./reply-words.ts";

export interface PageKept {
  readonly records: RecordKeeper;
  readonly refused: Set<string>;
  waiting: readonly FoldedEvent[];
  report: (failure: Failure) => void;
}
interface Folded {
  readonly kind: "folded";
  readonly item: string;
  readonly toast: boolean;
  readonly isRead: boolean;
}
interface Told extends Applied {
  readonly kind: "refused" | "rejected" | "seen";
  readonly toast: false;
}
export type Outcome = Folded | Told;

export interface Arrivals {
  news: (events: unknown, isAsked: (id: string) => boolean) => readonly string[];
  apply: (events: unknown) => readonly Outcome[];
  applyWaiting: () => readonly Outcome[];
  isWaiting: (id: string) => boolean;
}

const isNews = ({ kind }: Fold): boolean => kind === "folded" || kind === "stale";

const pages = new WeakMap<DoneStore, Map<string, PageKept>>();

export function pageFor(store: DoneStore, reviewId: string): PageKept {
  const reviews = pages.get(store) ?? new Map<string, PageKept>();
  pages.set(store, reviews);
  const known = reviews.get(reviewId);
  if (known) return known;
  const refused = new Set<string>();
  const keeper = createRecordKeeper(store, reviewId, (refusal) => {
    page.report(refusal);
  });
  const page: PageKept = {
    records: {
      ...keeper,
      keep: (item) => {
        const answer = keeper.keep(item);
        if (answer === "kept") refused.add(item.id);
        else refused.delete(item.id);
        return answer;
      }
    },
    refused,
    waiting: [],
    report: () => undefined
  };
  reviews.set(reviewId, page);
  return page;
}

const read = (events: unknown): readonly PolledEvent[] => {
  const list: readonly unknown[] = Array.isArray(events) ? events : [];
  return list.map(readPolledEvent).filter(isPresent);
};

const isPresent = <T>(value: T | null): value is T => value !== null;

export function createArrivals(port: {
  readonly page: PageKept;
  readonly rail: Pick<DoneRail, "failures" | "getCard" | "upsertCard" | "clearCardBadge" | "isCardCollapsed">;
  readonly cards: Pick<DoneCards, "say" | "handOver">;
  readonly marks: ReadMarkBook;
  readonly counters: { refused: number };
  readonly isReadOnly: () => boolean;
  readonly isInSight: (item: Item) => boolean;
  readonly isInReview: (id: string) => boolean;
}): Arrivals {
  const { page, rail, cards, marks } = port;
  const { records } = page;

  function isReadOnArrival(item: Item): boolean {
    if (toolRoundOf(item) !== null || !needsToSeeReply(item.reply)) return true;
    return port.isInSight(item) && !rail.isCardCollapsed(item.id);
  }

  function landed(item: Item, next: Item): Folded {
    records.keep(next);
    cards.handOver(next);
    cards.say(next.id, noticeOf(next) ?? null);
    if (next.state === STATE.HANDLED) for (const code of ANCHOR_FAILURE_CODES) rail.clearCardBadge(next.id, code);
    return {
      kind: "folded",
      item: next.id,
      toast: replyStamp(item) !== replyStamp(next),
      isRead: isReadOnArrival(next)
    };
  }

  function answer(item: Item, event: FoldedEvent): Outcome | null {
    const fold = foldReply(item, event);
    switch (fold.kind) {
      case "nothing":
        return null;
      case "wait":
        page.waiting = [
          ...page.waiting.filter((held) => held.item !== event.item || held.reply.at !== event.reply.at),
          event
        ];
        return null;
      case "stale":
        port.counters.refused += 1;
        if (!rail.getCard(item.id)) rail.upsertCard(item);
        cards.say(item.id, staleNotice(agentName(event.reply)));
        return { kind: "refused", item: item.id, toast: false };
      case "folded":
        return landed(item, fold.next);
    }
  }

  function applyOne(event: PolledEvent): Outcome | null {
    if (event.kind === "rejected") {
      rail.failures.add(failure("REPLY_LINE_MALFORMED", event.detail));
      return { kind: "rejected", item: null, toast: false };
    }
    const item = records.item(event.item);
    if (!item) return null;
    if (event.kind === "folded") return answer(item, event);
    return marks.adopt(item, event.stamp) ? { kind: "seen", item: item.id, toast: false } : null;
  }

  function markArrived(outcomes: readonly Outcome[]): void {
    if (port.isReadOnly()) return;
    const read = new Map<string, boolean>();
    for (const one of outcomes) if (one.kind === "folded") read.set(one.item, one.isRead);
    if (read.size === 0) return;
    const order = new Map([...read.keys()].map((id, at) => [id, at]));
    const place = (item: Item): number => order.get(item.id) ?? order.size;
    const items = [...records.items()].sort((a, b) => place(a) - place(b));
    marks.read(items, (item) => read.get(item.id) === true);
  }

  function applyAll(events: readonly PolledEvent[]): readonly Outcome[] {
    const outcomes = events.map(applyOne).filter(isPresent);
    markArrived(outcomes);
    return outcomes;
  }

  function takeDue(): readonly FoldedEvent[] {
    const due: FoldedEvent[] = [];
    page.waiting = page.waiting.filter((event) => {
      const item = records.item(event.item);
      if (!item) return port.isInReview(event.item);
      if (foldReply(item, event).kind === "wait") return true;
      due.push(event);
      return false;
    });
    return due;
  }

  return {
    news: (events, isAsked) =>
      read(events).flatMap((event) => {
        if (event.kind !== "folded" || !isAsked(event.item)) return [];
        const item = records.item(event.item);
        return item && isNews(foldReply(item, event)) ? [item.id] : [];
      }),
    apply: (events) => applyAll(read(events)),
    applyWaiting: () => (page.waiting.length === 0 ? [] : applyAll(takeDue())),
    isWaiting: (id) => page.waiting.some((held) => held.item === id)
  };
}
