/*
 * read-when: Undone words come back after a reload.
 */

import { tolerateStorageQuota } from "../../../contract/failures.ts";
import { isValidItem } from "../../../contract/item-check.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import type { Context, Item, Region } from "../../../contract/record.ts";
import type { StoragePort } from "./browser-storage.ts";
import { requireReviewId, writeJson } from "./stored-json.ts";

export const UNDONE_KEPT = 50;

export interface UndoneEdit {
  readonly item: Item;
  readonly region: Region;
  readonly context: Context;
}
export interface UndoneEdits {
  undoneEdit: (reviewId: string, id: string) => UndoneEdit | null;
  keepUndone: (reviewId: string, undone: UndoneEdit) => void;
  dropUndone: (reviewId: string, id: string) => void;
}

const UNDONE_PREFIX = "lahe.undone.v1:";

function isUndone(value: unknown): value is UndoneEdit {
  return isJsonObject(value) && isValidItem(value["item"]) && isJsonObject(value["region"]) && isJsonObject(value["context"]);
}

function listIn(text: string | null): readonly UndoneEdit[] {
  if (text === null) return [];
  try {
    const stored: unknown = JSON.parse(text);
    return Array.isArray(stored) ? stored.filter(isUndone) : [];
  } catch {
    return [];
  }
}

export function createUndoneEdits(storage: StoragePort): UndoneEdits {
  const refused = new Map<string, readonly UndoneEdit[]>();
  let lastRead: { readonly key: string; readonly text: string | null; readonly list: readonly UndoneEdit[] } | null = null;

  function read(reviewId: string): readonly UndoneEdit[] {
    requireReviewId(reviewId);
    const held = refused.get(reviewId);
    if (held) return held;
    const key = UNDONE_PREFIX + reviewId;
    const text = storage.getItem(key);
    if (lastRead?.key !== key || lastRead.text !== text) lastRead = { key, text, list: listIn(text) };
    return lastRead.list;
  }

  function write(reviewId: string, list: readonly UndoneEdit[]): void {
    const failure = tolerateStorageQuota(() => {
      writeJson(storage, UNDONE_PREFIX + reviewId, list);
    });
    if (failure) refused.set(reviewId, list);
    else refused.delete(reviewId);
  }

  const without = (reviewId: string, id: string): readonly UndoneEdit[] => read(reviewId).filter(({ item }) => item.id !== id);

  return {
    undoneEdit: (reviewId, id) => read(reviewId).find(({ item }) => item.id === id) ?? null,
    keepUndone: (reviewId, undone) => {
      write(reviewId, [...without(reviewId, undone.item.id), undone].slice(-UNDONE_KEPT));
    },
    dropUndone: (reviewId, id) => {
      const kept = without(reviewId, id);
      if (kept.length < read(reviewId).length) write(reviewId, kept);
    }
  };
}
