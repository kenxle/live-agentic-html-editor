/*
 * read-when: Changing how records are stored in the browser, or when a comment or edit is lost, comes back or shows out of order after a reload.
 */

import { validateItem } from "../../../contract/item-check.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import type { Item } from "../../../contract/record.ts";
import { collapsePageCheckNote } from "../../../domain/page-check.ts";
import type { ListableStorage } from "./browser-storage.ts";
import type { Stamps } from "./stamps.ts";
import { readJson, requireReviewId, writeJson } from "./stored-json.ts";

export interface ItemStore {
  read: (reviewId: string) => Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  put: (reviewId: string, items: readonly Item[]) => void;
  remove: (reviewId: string, id: string) => boolean;
  holdReview: (reviewId: string) => void;
  releaseReview: (reviewId: string) => void;
}

interface Held {
  readonly items: Map<string, Item>;
  readonly legacy: ReadonlySet<string>;
  readonly pending: Set<string>;
  listed: Set<string>;
  removed: readonly string[];
  stamp: string | null;
  legacyStamp: string | null;
}

const ITEM_PREFIX = "lahe.item.v2:";
const INDEX_PREFIX = "lahe.index.v2:";
const OLD_LIST_PREFIX = "lahe.items.v1:";

const itemKey = (reviewId: string, id: string): string => ITEM_PREFIX + reviewId + ":" + id;
const indexKey = (reviewId: string): string => INDEX_PREFIX + reviewId;
const oldListKey = (reviewId: string): string => OLD_LIST_PREFIX + reviewId;

const isId = (value: unknown): value is string => typeof value === "string" && value !== "";

function isStoredItem(value: unknown, id: string): value is Item {
  return isJsonObject(value) && value["id"] === id;
}

function idsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isId) : [];
}

function revOf(item: { readonly rev?: unknown }): number {
  return typeof item.rev === "number" ? item.rev : 0;
}

function timeOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isNewer(candidate: Item, held: Item): boolean {
  if (revOf(candidate) !== revOf(held)) return revOf(candidate) > revOf(held);
  return timeOf(candidate.updated_at) > timeOf(held.updated_at);
}

function byCreation(first: Item, second: Item): number {
  const a = timeOf(first.created_at);
  const b = timeOf(second.created_at);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function createItemStore(storage: ListableStorage, stamps: Stamps): ItemStore {
  const cache = new Map<string, Held>();
  const holding = new Set<string>();
  const scanned = new Set<string>();

  function writeIndex(reviewId: string, ids: readonly string[], removed: readonly string[]): void {
    writeJson(storage, indexKey(reviewId), { ids, removed });
  }

  function unlisted(reviewId: string, known: ReadonlyMap<string, Item>, removed: ReadonlySet<string>): Item[] {
    if (scanned.has(reviewId) || typeof storage.key !== "function") return [];
    const prefix = itemKey(reviewId, "");
    const ids: string[] = [];
    for (let at = 0; at < (storage.length ?? 0); at += 1) {
      const name = storage.key(at);
      if (name?.startsWith(prefix)) ids.push(name.slice(prefix.length));
    }
    const found: Item[] = [];
    for (const id of ids) {
      if (!isId(id) || removed.has(id) || known.has(id)) continue;
      const got = readJson(storage, itemKey(reviewId, id));
      if (isStoredItem(got, id)) found.push(collapsePageCheckNote(got));
    }
    return found.sort(byCreation);
  }

  function parse(reviewId: string, stamp: string | null, legacyStamp: string | null): Held {
    const index = readJson(storage, indexKey(reviewId));
    const fields = isJsonObject(index) ? index : {};
    const removedList = idsIn(fields["removed"]);
    const removed = new Set(removedList);
    const items = new Map<string, Item>();
    for (const id of idsIn(fields["ids"])) {
      if (removed.has(id) || items.has(id)) continue;
      const got = readJson(storage, itemKey(reviewId, id));
      if (isStoredItem(got, id)) items.set(id, collapsePageCheckNote(got));
    }
    const listed = new Set(items.keys());
    for (const item of unlisted(reviewId, items, removed)) items.set(item.id, item);

    const legacy = new Set<string>();
    const pending = new Set<string>();
    const old = readJson(storage, oldListKey(reviewId));
    const entries: readonly unknown[] = Array.isArray(old) ? old : [];
    for (const entry of entries) {
      const id = isJsonObject(entry) ? entry["id"] : undefined;
      if (!isId(id) || !isStoredItem(entry, id)) continue;
      legacy.add(id);
      if (removed.has(id)) continue;
      const theirs = collapsePageCheckNote(entry);
      const ours = items.get(id);
      if (ours && !isNewer(theirs, ours)) continue;
      items.set(id, theirs);
      pending.add(id);
    }
    return { items, legacy, pending, listed, removed: removedList, stamp, legacyStamp };
  }

  function writeDownOldList(reviewId: string, held: Held): void {
    const ids = [...held.items.keys()];
    if (held.pending.size === 0 && ids.every((id) => held.listed.has(id))) return;
    try {
      for (const id of held.pending) writeJson(storage, itemKey(reviewId, id), held.items.get(id));
      const removed = held.removed.filter((id) => held.legacy.has(id));
      writeIndex(reviewId, ids, removed);
      held.pending.clear();
      held.listed = new Set(ids);
      held.removed = removed;
      held.stamp = stamps.move(indexKey(reviewId));
    } catch {
      return;
    }
  }

  function load(reviewId: string): Held {
    requireReviewId(reviewId);
    const stamp = stamps.current(indexKey(reviewId));
    const legacyStamp = stamps.current(oldListKey(reviewId));
    const cached = cache.get(reviewId);
    if (cached && cached.stamp === stamp && cached.legacyStamp === legacyStamp) return cached;
    const held = parse(reviewId, stamp, legacyStamp);
    scanned.add(reviewId);
    cache.set(reviewId, held);
    if (holding.has(reviewId)) writeDownOldList(reviewId, held);
    return held;
  }

  function put(reviewId: string, items: readonly Item[]): void {
    for (const item of items) validateItem(item);
    const held = load(reviewId);
    const stored = items.map((item) => ({ ...collapsePageCheckNote(item) }));
    let landed = false;
    try {
      for (const item of stored) {
        writeJson(storage, itemKey(reviewId, item.id), item);
        landed = true;
      }
      const written = new Set(stored.map((item) => item.id));
      const revived = held.removed.some((id) => written.has(id));
      if (revived || stored.some((item) => !held.listed.has(item.id))) {
        const ids = [...new Set([...held.items.keys(), ...written])];
        const removed = held.removed.filter((id) => !written.has(id) && held.legacy.has(id));
        writeIndex(reviewId, ids, removed);
        held.listed = new Set(ids);
        held.removed = removed;
      }
      for (const item of stored) {
        held.items.set(item.id, item);
        held.pending.delete(item.id);
      }
      held.stamp = stamps.move(indexKey(reviewId));
    } catch (refused) {
      if (landed) {
        cache.delete(reviewId);
        scanned.delete(reviewId);
      }
      throw refused;
    }
  }

  return {
    put,
    read: (reviewId) => [...load(reviewId).items.values()].map((item) => ({ ...item })),
    readItem: (reviewId, id) => {
      const item = load(reviewId).items.get(id);
      return item ? { ...item } : null;
    },
    remove: (reviewId, id) => {
      const held = load(reviewId);
      if (!held.items.has(id)) return false;
      const ids = [...held.items.keys()].filter((each) => each !== id);
      const removed = [...new Set(held.legacy.has(id) ? [...held.removed, id] : held.removed)].filter((each) =>
        held.legacy.has(each)
      );
      writeIndex(reviewId, ids, removed);
      held.items.delete(id);
      held.pending.delete(id);
      held.listed = new Set(ids);
      held.removed = removed;
      storage.removeItem(itemKey(reviewId, id));
      held.stamp = stamps.move(indexKey(reviewId));
      return true;
    },
    holdReview: (reviewId) => {
      holding.add(reviewId);
      cache.delete(reviewId);
      scanned.delete(reviewId);
    },
    releaseReview: (reviewId) => {
      holding.delete(reviewId);
    }
  };
}
