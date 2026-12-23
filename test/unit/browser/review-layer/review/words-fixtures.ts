/*
 * read-when: A comment record or session test needs a store that can be made full, and the things that listen to it.
 */

import type { CommentEvent, CommentRecords, ChangeNote } from "../../../../../src/browser/review-layer/review/comment-records.ts";
import { createCommentRecords } from "../../../../../src/browser/review-layer/review/comment-records.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Failure } from "../../../../../src/contract/failures.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import type { FakeStorage } from "../support/fake-storage.ts";

export const REVIEW = "rev_1";
export const PAGE = { origin: "http://localhost:3000", path: "/clients", title: "Clients", seq: 1, source_hint: null };

export interface Told {
  readonly item: Item;
  readonly event: CommentEvent;
  readonly madeOn: Element | null;
  readonly note: ChangeNote | undefined;
}

export interface Rig {
  readonly records: CommentRecords;
  readonly store: Store;
  readonly backing: FakeStorage;
  readonly told: Told[];
  readonly raised: Failure[];
  fill: () => void;
  free: () => void;
  stored: (id: string) => Item | null;
}

export function quotaError(): Error {
  const error = new Error("The quota has been exceeded.");
  error.name = "QuotaExceededError";
  return error;
}

export function rig(options: { readonly pageOnly?: () => string } = {}): Rig {
  const backing = fakeStorage();
  const full = { now: false };
  const realSet = backing.setItem.bind(backing);
  backing.setItem = (key, value) => {
    if (full.now) throw quotaError();
    realSet(key, value);
  };
  const store = createStore({ backing });
  const scoped = options.pageOnly;
  const view = scoped
    ? {
        read: (review: string) => store.read(review).filter((item) => item.page_path === scoped()),
        readItem: (review: string, id: string) => {
          const found = store.readItem(review, id);
          return found && found.page_path === scoped() ? found : null;
        },
        write: (review: string, item: Item) => store.write(review, item),
        remove: (review: string, id: string) => store.remove(review, id)
      }
    : store;
  const raised: Failure[] = [];
  const told: Told[] = [];
  const records = createCommentRecords({
    store: view,
    reviewId: REVIEW,
    onFailure: (failure) => {
      raised.push(failure);
    }
  });
  records.onChange((item, event, madeOn, note) => {
    told.push({ item, event, madeOn, note });
  });
  return {
    records,
    store,
    backing,
    told,
    raised,
    fill: () => {
      full.now = true;
    },
    free: () => {
      full.now = false;
    },
    stored: (id) => store.readItem(REVIEW, id)
  };
}
