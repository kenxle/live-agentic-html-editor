/*
 * read-when: A test of an edit's records needs a store that can be made full, a queue it can read, or the things that listen.
 */

import { createEditRecords } from "../../../../../src/browser/review-layer/editing/edit-records.ts";
import type { EditEvent, EditPost, EditRecords } from "../../../../../src/browser/review-layer/editing/edit-records.ts";
import { openedEdit } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import type { EditOrigin } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import { versionOfMarkup } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import type { Sitting } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Failure } from "../../../../../src/contract/failures.ts";
import { PLACEMENT, emptyContext, emptyRegion } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import type { FakeStorage } from "../support/fake-storage.ts";

export const REVIEW = "review-edits";
export const WORDS = "Warm up for ten minutes.";
export const ORIGIN: EditOrigin = {
  page_origin: "http://localhost:3000",
  page_path: "/plan",
  page_title: "Plan",
  page_seq: 1,
  source_hint: null,
  region: emptyRegion(),
  context: emptyContext()
};

export type Posted = { readonly item: Item; readonly options: EditPost | undefined } | { readonly deleted: Item };
export interface EditRig {
  readonly records: EditRecords;
  readonly store: Store;
  readonly storage: FakeStorage;
  readonly posted: Posted[];
  readonly told: { readonly item: Item; readonly event: EditEvent }[];
  readonly failures: Failure[];
  readonly log: string[];
  fill: () => void;
  free: () => void;
  moveTo: (path: string) => void;
  stored: (id: string) => Item | null;
}

export function sitting(html: string, more: Partial<Sitting> = {}): Sitting {
  return { anchor: versionOfMarkup(html), anchorTagAfter: null, blocks: [], placement: PLACEMENT.AFTER_ANCHOR, ...more };
}

export function opened(html: string = WORDS): Item {
  return openedEdit(versionOfMarkup(html), ORIGIN);
}

export function editRig(storage: FakeStorage = fakeStorage()): EditRig {
  const store = createStore({ backing: storage });
  const posted: Posted[] = [];
  const told: { item: Item; event: EditEvent }[] = [];
  const failures: Failure[] = [];
  const log: string[] = [];
  let path = "/plan";
  const records = createEditRecords({
    store: {
      read: (review) => store.read(review).filter((item) => item.page_path === path),
      readItem: (review, id) => {
        const item = store.readItem(review, id);
        return item?.page_path === path ? item : null;
      },
      write: store.write,
      remove: store.remove
    },
    reviewId: REVIEW,
    sync: {
      recordItem: (item, options) => {
        posted.push({ item, options });
        log.push("queued " + String(item.after));
      },
      deleteItem: (item) => {
        posted.push({ deleted: item });
        log.push("queued a delete");
      }
    },
    onFailure: (failure) => {
      failures.push(failure);
    }
  });
  records.onChange((item, event) => {
    told.push({ item, event });
    log.push("told " + event);
  });
  return {
    records,
    store,
    storage,
    posted,
    told,
    failures,
    log,
    fill: () => {
      storage.refuse = "";
    },
    free: () => {
      storage.refuse = null;
    },
    moveTo: (next) => {
      path = next;
    },
    stored: (id) => store.readItem(REVIEW, id)
  };
}
