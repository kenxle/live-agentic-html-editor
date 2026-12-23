/*
 * read-when: Changing which event a change of a record is, or what the event carries.
 */

import { EVENT, newEvent } from "../../../../contract/events.ts";
import type { EventType, NewEventInput, WireEvent } from "../../../../contract/events.ts";
import { STATE } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { isSafeId } from "../../../../contract/safe-id.ts";
import { isDraft } from "../../../../domain/item-status.ts";
import { randomId } from "../../../../domain/mint.ts";
import { replyStamp } from "../../../../domain/reply-unread.ts";
import type { Store } from "../../storage/store.ts";

export interface ItemEvents {
  written(item: Item, existing: boolean): WireEvent;
  deleted(item: Item): WireEvent | null;
  closed(item: Item): WireEvent | null;
  replySeen(item: Item): WireEvent | null;
}

type Fields = Omit<NewEventInput, "event" | "event_id" | "review">;

function pageFields(item: Item): Fields {
  return {
    item: item.id,
    rev: item.rev,
    page_path: item.page_path,
    page_title: item.page_title,
    page_seq: item.page_seq,
    source_hint: typeof item.source_hint === "string" ? item.source_hint : null
  };
}

export function createItemEvents(
  review: string,
  store: Pick<Store, "acknowledgedRev" | "pendingEvents">
): ItemEvents {
  const seen = new Set<string>();

  function event(type: EventType, fields: Fields): WireEvent {
    if (!isSafeId(review)) throw new Error("sync: a review id is required; browser storage and the wire are both keyed by it");
    return newEvent({ ...fields, event: type, event_id: randomId("evt"), review });
  }

  function heardOf(id: string): boolean {
    if (seen.has(id)) return true;
    if (store.acknowledgedRev(review, id) !== null) return true;
    return store.pendingEvents(review).some((queued) => queued["item"] === id);
  }

  function typeFor(item: Item, existing: boolean): EventType {
    if (existing) return EVENT.ITEM_CONTENT;
    if (item.state === STATE.READY) return EVENT.ITEM_READY;
    return seen.has(item.id) ? EVENT.ITEM_CONTENT : EVENT.ITEM_CREATED;
  }

  return {
    written: (item, existing) => {
      const type = typeFor(item, existing);
      seen.add(item.id);
      return event(type, { ...pageFields(item), payload: { draft: isDraft(item), record: item } });
    },
    deleted: (item) => {
      if (!item.id || !heardOf(item.id)) return null;
      seen.delete(item.id);
      return event(EVENT.ITEM_DELETED, { ...pageFields(item), payload: { record: item } });
    },
    closed: (item) => {
      if (!item.id || !heardOf(item.id)) return null;
      const at = item.closed_at;
      return event(EVENT.ITEM_CLOSED, { ...pageFields(item), ...(at ? { ts: at } : {}) });
    },
    replySeen: (item) => {
      const stamp = replyStamp(item);
      if (!item.id || !stamp) return null;
      return event(EVENT.REPLY_SEEN, { item: item.id, payload: { stamp } });
    }
  };
}
