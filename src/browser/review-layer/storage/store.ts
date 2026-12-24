/*
 * read-when: Adding a member to the browser store, or changing which of the helper's records a page takes in.
 * not-for: How the helper stores records on disk; see src/service/store.js.
 */

import { isValidItem } from "../../../contract/item-check.ts";
import type { Item } from "../../../contract/record.ts";
import { isDraft } from "../../../domain/item-status.ts";
import { memoryStorage, pageStorage } from "./browser-storage.ts";
import type { ListableStorage, StoragePort } from "./browser-storage.ts";
import { createChipStore } from "./chips.ts";
import type { ChipStore } from "./chips.ts";
import { createDeliveryMarks } from "./delivery-marks.ts";
import type { DeliveryMarks } from "./delivery-marks.ts";
import { createFollowupDrafts } from "./followup-drafts.ts";
import type { FollowupDrafts } from "./followup-drafts.ts";
import { createItemStore } from "./item-store.ts";
import type { ItemStore } from "./item-store.ts";
import { createOutbox } from "./outbox.ts";
import type { Outbox } from "./outbox.ts";
import { createPreferences } from "./preferences.ts";
import type { Preferences } from "./preferences.ts";
import { createStamps } from "./stamps.ts";
import { createUndoneEdits } from "./undone-edits.ts";
import type { UndoneEdits } from "./undone-edits.ts";
import { createWindowClaims } from "./window-claim.ts";
import type { LockPort, WindowClaims } from "./window-claim.ts";
import { createWindowSession } from "./window-session.ts";
import type { WindowSession } from "./window-session.ts";

export interface StoreOptions {
  readonly backing?: ListableStorage;
  readonly sessionBacking?: StoragePort;
  readonly locks?: LockPort | null;
}

export interface Store extends Preferences, ChipStore, FollowupDrafts, UndoneEdits, WindowSession, WindowClaims {
  read: ItemStore["read"];
  readItem: ItemStore["readItem"];
  write: (reviewId: string, item: Item) => Item;
  remove: ItemStore["remove"];
  adopt: (reviewId: string, records: readonly unknown[]) => Item[];
  pendingEvents: Outbox["events"];
  pendingCount: Outbox["count"];
  queueEvent: Outbox["queue"];
  acknowledge: Outbox["acknowledge"];
  markAcknowledged: (reviewId: string, marked: readonly Pick<Item, "id" | "rev">[]) => void;
  acknowledgedRev: DeliveryMarks["confirmedRev"];
  markRefused: DeliveryMarks["refuse"];
  clearRefused: DeliveryMarks["clearRefusal"];
  refusedFor: DeliveryMarks["refusalFor"];
}

function isLockPort(value: unknown): value is LockPort {
  return typeof value === "object" && value !== null && "request" in value && typeof value.request === "function";
}

function pageLocks(): LockPort | null {
  const navigator: unknown = Reflect.get(globalThis, "navigator");
  if (typeof navigator !== "object" || navigator === null || !("locks" in navigator)) return null;
  return isLockPort(navigator.locks) ? navigator.locks : null;
}

export function createStore(options: StoreOptions = {}): Store {
  const backing = options.backing ?? pageStorage("localStorage");
  const stamps = createStamps(backing);
  const items = createItemStore(backing, stamps);
  const outbox = createOutbox(backing, stamps);
  const marks = createDeliveryMarks(backing);
  const session = createWindowSession(options.sessionBacking ?? pageStorage("sessionStorage"));
  const claims = createWindowClaims({
    storage: backing,
    locks: options.locks === undefined ? pageLocks() : options.locks,
    windowId: session.windowId,
    onTaken: items.holdReview
  });
  const removedHere = new Set<string>();
  const removal = (reviewId: string, id: string): string => JSON.stringify([reviewId, id]);

  function adopt(reviewId: string, records: readonly unknown[]): Item[] {
    const held = new Set(items.read(reviewId).map((item) => item.id));
    const queued = new Set(outbox.events(reviewId).map((event) => event["item"]));
    const taken: Item[] = [];
    for (const record of records) {
      if (!isValidItem(record) || isDraft(record)) continue;
      if (held.has(record.id) || queued.has(record.id) || removedHere.has(removal(reviewId, record.id))) continue;
      held.add(record.id);
      taken.push({ ...record });
    }
    if (taken.length === 0) return [];
    marks.confirm(reviewId, taken);
    items.put(reviewId, taken);
    return taken;
  }

  return {
    ...createPreferences(backing),
    ...createChipStore(backing),
    ...createFollowupDrafts(backing),
    ...createUndoneEdits(backing),
    ...session,
    claimWindow: claims.claimWindow,
    releaseWindow: (reviewId) => {
      items.releaseReview(reviewId);
      claims.releaseWindow(reviewId);
    },
    read: items.read,
    readItem: items.readItem,
    write: (reviewId, item) => {
      items.put(reviewId, [item]);
      return item;
    },
    remove: (reviewId, id) => {
      const removed = items.remove(reviewId, id);
      if (removed) removedHere.add(removal(reviewId, id));
      return removed;
    },
    adopt,
    pendingEvents: outbox.events,
    pendingCount: outbox.count,
    queueEvent: outbox.queue,
    acknowledge: outbox.acknowledge,
    markAcknowledged: (reviewId, marked) => {
      marks.confirm(reviewId, marked.filter((mark) => items.readItem(reviewId, mark.id)?.rev === mark.rev));
    },
    acknowledgedRev: marks.confirmedRev,
    markRefused: marks.refuse,
    clearRefused: marks.clearRefusal,
    refusedFor: marks.refusalFor
  };
}

export const shared: Store = createStore({ sessionBacking: memoryStorage() });
