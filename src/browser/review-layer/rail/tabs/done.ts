/*
 * read-when: Changing what happens when answers arrive, or when a tab is visited.
 */

import { EVENT, newEvent } from "../../../../contract/events.ts";
import { tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { Item } from "../../../../contract/record.ts";
import { isSafeId } from "../../../../contract/safe-id.ts";
import { randomId } from "../../../../domain/mint.ts";
import { needsToSeeReply, unseenReplyIds } from "../../../../domain/reply-unread.ts";
import { paneForItem } from "../card-place.ts";
import { TAB, TABS } from "../rail-names.ts";
import type { TabName } from "../rail-names.ts";
import { createArrivals, pageFor } from "./arrivals.ts";
import type { Outcome } from "./arrivals.ts";
import { createContinuing } from "./continuing.ts";
import type { Continued } from "./continuing.ts";
import { createDoneCards } from "./done-cards.ts";
import { DONE_CSS } from "./done-css.ts";
import type { Applied, CardsComing, DoneTab, DoneTabOptions, TabSync } from "./done-types.ts";
import { createDrawEach } from "./draw-each.ts";
import type { BoxPort } from "./message-box.ts";
import { createReadMarks } from "./read-marks.ts";
import { createReplyToasts, lifeOf } from "./reply-toasts.ts";
import { createVisits } from "./visits.ts";

const ALL_IN: CardsComing = { isIn: () => true, letIn: () => undefined };

const isPresent = <T>(value: T | null): value is T => value !== null;

function focusCard(card: HTMLElement | null): void {
  if (!card) return;
  card.tabIndex = -1;
  card.focus();
}

export function createDoneTab(options: DoneTabOptions): DoneTab {
  const { store, allStore, reviewId, overlay: rail, comments } = options;
  const page = options.document === undefined ? globalThis.document : options.document;
  const syncNow = (): TabSync | null => options.sync?.() ?? null;
  const isReadOnly = options.isReadOnly ?? ((): boolean => false);
  const isHidden = options.isHidden ?? ((): boolean => false);
  const isQuiet = (): boolean => isReadOnly() || isHidden();
  const { coming = ALL_IN } = options;
  const drawEach = createDrawEach();

  const kept = pageFor(store, reviewId);
  kept.report = (refusal) => {
    rail.failures.add(refusal);
  };
  const { records } = kept;
  const life = lifeOf(reviewId);
  const counters = { refused: 0 };
  let unwatch: readonly (() => void)[] = [];
  let mounted = false;
  let turned = new Set<string>();

  const marks = createReadMarks(store, reviewId, (item) => {
    const sync = syncNow();
    if (sync) tolerateStorageQuota(() => { sync.markReplySeen(item); }, kept.report);
  });
  const visits = createVisits(rail, marks);
  const isInReview = (id: string): boolean => Boolean(allStore?.readItem(reviewId, id));
  const isInSight = (item: Item): boolean => !isHidden() && visits.isWatching(paneForItem(item));

  const toasts = createReplyToasts({
    rail,
    life,
    item: (id) => records.item(id),
    unread: () => {
      const items = records.items();
      const unread = new Set(unseenReplyIds(items, marks.marks()));
      return items.filter((item) => unread.has(item.id));
    },
    isQuiet,
    isWatching: isInSight,
    open: jumpToCard,
    openTabOf: openTabFor,
    read: readOne,
    now: Date.now,
    timers: page?.defaultView ?? null
  });

  const continuing = createContinuing({
    records,
    post: postReady,
    readDraft: (id) => cards.box(id)?.field.value ?? store.readFollowupDraft(reviewId, id),
    clearDraft: (id) => {
      tolerateStorageQuota(() => {
        store.clearFollowupDraft(reviewId, id);
      }, kept.report);
    },
    isReadOnly
  });

  const boxPort = (id: string): BoxPort => ({
    readDraft: () => store.readFollowupDraft(reviewId, id),
    writeDraft: (words) => {
      if (!isReadOnly()) store.writeFollowupDraft(reviewId, id, words);
    },
    clearDraft: () => undefined,
    onFailure: kept.report,
    sendKey: () => store.readSendKey(),
    isHeld: () => rail.isHeld(),
    isReadOnly,
    nudge: () => {
      rail.nudgeRefusal();
    },
    send: (words) => {
      const sent = continuing.followUp(id, words);
      showContinued(sent, false);
      return sent.kind === "sent";
    }
  });

  const cards = createDoneCards({
    page,
    rail,
    box: boxPort,
    answer: (id, which) => {
      showContinued(continuing.answerProofread(id, which), true);
    },
    unpaint: (id) => comments?.unpaint?.(id),
    isReadOnly,
    isRefused: (id) => kept.refused.has(id)
  });

  const arrivals = createArrivals({ page: kept, rail, cards, marks, counters, isReadOnly, isInSight, isInReview });

  function paintUnseen(items: readonly Item[]): void {
    toasts.settled(visits.paint(items));
  }

  function visit(tab: TabName): void {
    marks.batch(() => {
      const items = records.items();
      visits.arrive(tab, items);
      paintUnseen(items);
    });
  }

  function endVisit(): void {
    visits.leave();
    paintUnseen(records.items());
  }

  function readOne(id: string): void {
    if (isReadOnly()) return;
    marks.batch(() => {
      const items = records.items();
      visits.opened(id, items);
      paintUnseen(items);
    });
  }

  function turnCards(ids: ReadonlySet<string>, folded: boolean): void {
    marks.batch(() => {
      const items = records.items();
      if (folded) for (const id of visits.fresh().ids.filter((one) => ids.has(one))) visits.folded(id, items);
      else marks.read(items, (item) => ids.has(item.id));
      paintUnseen(items);
    });
  }

  function readOpenTab(): void {
    if (mounted && !isQuiet() && !rail.isCollapsed()) visit(rail.currentTab());
  }

  function refresh(): void {
    if (!mounted) return;
    const told = marks.batch(() => {
      const due = arrivals.applyWaiting();
      const landed = isReadOnly() ? [] : records.retry();
      rail.batchCards(drawAll);
      for (const item of landed) kept.refused.delete(item.id);
      return due;
    });
    tell(told);
  }

  function refreshAfterThisTask(): void {
    queueMicrotask(refresh);
  }

  function drawAll(): void {
    forgetGoneItems();
    rail.ensureStyleSheet("tab_done", DONE_CSS);
    const items = records.items();
    const day = new Date().toDateString();
    drawEach(items.filter(({ id }) => coming.isIn(id)), (item) => {
      cards.draw(item, day);
    });
    cards.drop(new Set(items.map((item) => item.id)));
    paintUnseen(items);
  }

  function drawNew(items: readonly Item[]): void {
    if (!mounted) return;
    const day = new Date().toDateString();
    drawEach(items, (item) => {
      cards.draw(item, day);
    });
    if (items.some((item) => needsToSeeReply(item.reply))) paintUnseen(records.items());
  }

  function showContinued(sent: Continued, stays: boolean): void {
    if (sent.kind === "refused") return;
    const { next, quiet, notice } = sent;
    coming.letIn([next.id]);
    refresh();
    if (!quiet) cards.say(next.id, notice);
    options.onContinued?.(next);
    refresh();
    if (quiet) return;
    comments?.repaint?.(next.id);
    rail.selectTab(stays ? paneForItem(next) : TAB.ACTIVE);
    rail.revealCard(next.id);
    focusCard(rail.cardNode(next.id));
  }

  function postReady(item: Item): boolean {
    const sync = syncNow();
    if (sync) return Boolean(sync.recordItem(item, { immediate: "ready" }));
    if (!isSafeId(reviewId)) throw new Error("the Done tab: a review id is required; storage is keyed by it");
    store.queueEvent(reviewId, newEvent({
      event: EVENT.ITEM_READY,
      event_id: randomId("evt"),
      review: reviewId,
      item: item.id,
      rev: item.rev,
      page_path: item.page_path,
      page_title: item.page_title,
      page_seq: item.page_seq,
      payload: { record: item }
    }));
    return true;
  }

  function applyReplies(events: unknown): readonly Applied[] {
    const outcomes = marks.batch(() => {
      coming.letIn(arrivals.news(events, (id) => !coming.isIn(id)));
      const applied = arrivals.apply(events);
      refresh();
      return applied;
    });
    return tell(outcomes);
  }

  function tell(outcomes: readonly Outcome[]): readonly Applied[] {
    return outcomes.map((one) => ({
      kind: one.kind,
      item: one.item,
      toast: one.toast && toasts.arrived(one.item) !== null
    }));
  }

  function forgetGoneItems(): void {
    if (!allStore || life.announced.size + life.neglected.size === 0) return;
    toasts.forget(new Set([...life.announced, ...life.neglected].filter(isInReview)));
  }

  function jumpToCard(id: string): void {
    const item = records.item(id);
    if (!item) return;
    coming.letIn([id]);
    rail.collapse(false);
    rail.selectTab(paneForItem(item));
    rail.revealCard(id);
    rail.setCardCollapsed(id, false);
    const card = rail.cardNode(id);
    card?.scrollIntoView({ block: "nearest" });
    focusCard(card);
    readOne(id);
  }

  function openTabFor(ids: readonly string[]): void {
    const tabs = ids.map((id) => records.item(id)).filter(isPresent).map(paneForItem);
    const inTab = (tab: TabName): number => tabs.filter((one) => one === tab).length;
    rail.collapse(false);
    const [first] = [...new Set(tabs)].sort((a, b) => inTab(b) - inTab(a));
    if (first) rail.selectTab(first);
  }

  function mount(): void {
    if (mounted) return;
    mounted = true;
    unwatch = [
      rail.onTabSelect((tab) => {
        if (isQuiet()) endVisit();
        else visit(tab);
      }),
      rail.onCollapse((collapsed) => {
        if (collapsed) endVisit();
        else if (!isQuiet()) visit(rail.currentTab());
      }),
      rail.onCardCollapse((id, folded, more) => {
        turned.add(id);
        if (more) return;
        const ids = turned;
        turned = new Set();
        if (folded || !isQuiet()) turnCards(ids, folded);
      }),
      comments?.onChange((item, event) => {
        if (event !== "ready" && event !== "reworded" && event !== "closed") return;
        if (arrivals.isWaiting(item.id)) refreshAfterThisTask();
      }) ?? ((): void => undefined)
    ];
    refresh();
    if (!options.sync || syncNow()) readOpenTab();
    toasts.waiting();
    toasts.start();
  }

  return {
    counters,
    mount,
    readOpenTab,
    refresh,
    drawNew,
    applyReplies,
    unmount: () => {
      for (const stop of unwatch) stop();
      unwatch = [];
      toasts.stop();
      visits.drop();
      cards.clear();
      mounted = false;
    },
    reopen: (id, how = {}) => {
      showContinued(continuing.reopen(id, how), false);
      return records.item(id);
    },
    followUp: (id, words) => {
      if (isReadOnly()) rail.nudgeRefusal();
      showContinued(continuing.followUp(id, words), false);
      return records.item(id);
    },
    setReadOnly: () => {
      cards.lock();
      toasts.waiting();
      toasts.start();
    },
    toastWaiting: () => toasts.waiting(),
    sweepNeglected: () => toasts.sweep(),
    neglectDelay: (ms) => toasts.delay(ms),
    followup: (id) => cards.box(id)?.node ?? null,
    focusFollowup: (id) => {
      const field = isReadOnly() ? null : (cards.box(id)?.field ?? null);
      field?.focus();
      return field;
    },
    thread: (id) => cards.thread(id),
    question: (id) => cards.question(id),
    questionIds: () => cards.questionIds(),
    rowCount: () => cards.rowCount(),
    unseenIds: () => TABS.flatMap((tab) => visits.unseen()[tab] ?? []),
    unseenByTab: () => visits.unseen(),
    markedIds: () => visits.marked(),
    freshIds: () => visits.fresh().ids,
    freshTab: () => visits.fresh().tab,
    announcedIds: () => [...life.announced],
    neglectedIds: () => [...life.neglected]
  };
}
