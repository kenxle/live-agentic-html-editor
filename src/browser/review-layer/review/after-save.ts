/*
 * read-when: A saved change is not sent, or its card says something else than the queue.
 */

import { STATE, isChoice, isRevert } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import type { EditEvent } from "../editing/edit-records.ts";
import type { CardsByName } from "../rail/cards-by-name.ts";
import type { ChangeNote, CommentEvent } from "./comment-records.ts";
import type { RecordBook } from "./record-book.ts";
import type { RecordOptions, Sync } from "./sync/sync-types.ts";

const isQueued: unique symbol = Symbol("queued");

export interface Queued {
  readonly item: Item;
  readonly [isQueued]: true;
}
export interface AfterSave {
  comment: (item: Item, event: CommentEvent, madeOn: Element | null, note?: ChangeNote) => void;
  edit: (item: Item, event: EditEvent) => void;
  placed: (item: Item) => void;
  closed: (item: Item) => void;
  pressed: (item: Item) => void;
}

export interface SavedCards extends Pick<CardsByName, "upsertCard" | "setCardNotice" | "setCardState"> {
  readonly removeCard: (id: string) => void;
}

const TOOK_BACK_NOTICE = "You took this back. The agent is asked to remove it from the source.";

export function postOptions(event: CommentEvent, note?: ChangeNote): RecordOptions | undefined {
  if (event === "ready") return { immediate: "ready" };
  return note?.withdrawnFromReady ? { withdrawnFromReady: true } : undefined;
}

export function queue(sync: Pick<Sync, "recordItem">, item: Item, options?: RecordOptions): Queued {
  sync.recordItem(item, options);
  return { item, [isQueued]: true };
}

export function drawQueued(rail: Pick<SavedCards, "upsertCard">, queued: Queued): void {
  rail.upsertCard(queued.item);
}

export function createAfterSave(options: {
  readonly book: RecordBook;
  readonly rail: SavedCards;
  readonly sync: Pick<Sync, "recordItem" | "deleteItem" | "closeItem">;
  readonly write: (item: Item) => "saved" | "refused";
  readonly bindElement: (id: string, element: Element) => void;
  readonly paintChoices: () => void;
  readonly refreshOpen: () => void;
  readonly refreshDone: () => void;
  readonly oweScan: () => void;
}): AfterSave {
  const { book, rail, sync, write, bindElement, paintChoices, refreshOpen, refreshDone, oweScan } = options;

  function commentRemoved(item: Item): void {
    book.took(item.id);
    rail.removeCard(item.id);
    sync.deleteItem(item);
    if (isChoice(item)) paintChoices();
  }

  return {
    comment: (item, event, madeOn, note) => {
      if (event === "closed") return;
      if (event === "removed") {
        commentRemoved(item);
        return;
      }
      book.took(item.id);
      if (madeOn) bindElement(item.id, madeOn);
      drawQueued(rail, queue(sync, item, postOptions(event, note)));
    },
    edit: (item, event) => {
      const isTyping = event === "typed";
      if (!isTyping) oweScan();
      const stored = book.took(item.id);
      if (stored) rail.upsertCard(stored);
      else rail.removeCard(item.id);
      if (isRevert(item) && item.reverts !== null) rail.setCardNotice(item.reverts, TOOK_BACK_NOTICE);
      if (!isTyping) refreshDone();
    },
    placed: (item) => {
      if (write(item) === "refused") {
        rail.upsertCard(item);
        return;
      }
      book.took(item.id);
      drawQueued(rail, queue(sync, item, { existing: true }));
    },
    closed: (item) => {
      if (write(item) === "refused") return;
      sync.closeItem(item);
      book.took(item.id);
      rail.upsertCard(item);
      rail.setCardState(item.id, STATE.HANDLED);
      refreshOpen();
      refreshDone();
      paintChoices();
    },
    pressed: (item) => {
      book.took(item.id);
      rail.upsertCard(item);
      refreshOpen();
      refreshDone();
      paintChoices();
    }
  };
}
