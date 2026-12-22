/*
 * read-when: A browser storage test needs a store with a lock that is granted or refused, or records to put in it.
 */

import assert from "node:assert/strict";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { LockPort } from "../../../../../src/browser/review-layer/storage/window-claim.ts";
import type { ListableStorage } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import type { ItemOverrides } from "../../../../support/data/record-fixtures.ts";

export const REVIEW = "review-b2";

const fixtures = createFixtures({ seed: "b2" });

export function record(note = "shorten this heading", overrides: ItemOverrides = {}): Item {
  return fixtures.comment({ state: STATE.DRAFT, note, ...overrides });
}

export function lockGiving(granted: boolean): LockPort {
  return {
    request: (...asked) => {
      const [name, , answer] = asked;
      return Promise.resolve(answer(granted ? { name } : null));
    }
  };
}

export function storeOver(backing: ListableStorage, locks: LockPort | null = null): Store {
  return createStore({ backing, locks });
}

export async function holding(backing: ListableStorage, granted = true): Promise<Store> {
  const store = createStore({ backing, locks: lockGiving(granted) });
  const claim = await store.claimWindow(REVIEW);
  assert.equal(claim.acquired, granted);
  return store;
}

export const itemKey: (id: string) => string = (id) => "lahe.item.v2:" + REVIEW + ":" + id;
export const INDEX_KEY: string = "lahe.index.v2:" + REVIEW;
export const STAMP_KEY: string = "lahe.gen.v1:" + INDEX_KEY;
export const OLD_KEY: string = "lahe.items.v1:" + REVIEW;
export const OLD_STAMP_KEY: string = "lahe.gen.v1:" + OLD_KEY;

export function notes(store: Store): (string | null)[] {
  return store.read(REVIEW).map((item) => item.note);
}
