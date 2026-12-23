/*
 * read-when: A comment is not saved, is saved and not sent, or comes back after it was deleted.
 */

import type { Failure } from "../../../contract/failures.ts";
import { tolerateStorageQuota } from "../../../contract/failures.ts";
import { validateItem } from "../../../contract/item-check.ts";
import { KIND, STATE, emptyContext, emptyRegion } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { bumpRev, newItem } from "../../../domain/item-revisions.ts";
import type { PageView } from "../../../domain/page-identity.ts";
import type { CommentTarget } from "./comment-target.ts";

export type CommentEvent = "opened" | "typed" | "reworded" | "ready" | "closed" | "removed";
export interface ChangeNote {
  readonly withdrawnFromReady: true;
}
export type CommentListener = (item: Item, event: CommentEvent, madeOn: Element | null, note?: ChangeNote) => void;
export type CommentPage = Partial<Pick<PageView, "origin" | "path" | "title" | "seq" | "source_hint">>;
export interface CommentStore {
  read: (reviewId: string) => readonly Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  write: (reviewId: string, item: Item) => unknown;
  remove: (reviewId: string, id: string) => boolean;
}
export type Kept = "saved" | "refused";
export interface CommentRecords {
  current: (id: string) => Item | null;
  save: (item: Item, event: CommentEvent, note?: ChangeNote) => Kept;
  tell: (item: Item, event: CommentEvent) => void;
  mint: (target: Pick<CommentTarget, "region" | "context" | "element">, page: CommentPage) => Item;
  mintNote: (page: CommentPage) => Item;
  mintReadyNote: (words: string, page: CommentPage) => Item | null;
  append: (id: string, words: string) => Item | null;
  remove: (id: string) => boolean;
  outstanding: () => readonly Item[];
  unsaved: () => readonly string[];
  revisionUnsent: (id: string) => boolean;
  onChange: (listener: CommentListener) => () => void;
}

type Waiting = Pick<Item, "note" | "state" | "updated_at"> & { readonly item: Item };

function laidOver(stored: Item, waiting: Waiting): Item {
  const slide = waiting.item.context.slide;
  return {
    ...stored,
    note: waiting.note,
    state: waiting.state,
    updated_at: waiting.updated_at,
    ...(slide ? { context: { ...stored.context, slide } } : {})
  };
}

export function newestFirst(items: readonly Item[]): readonly Item[] {
  const when = (item: Item): string => item.updated_at || item.created_at;
  return [...items].reverse().sort((a, b) => when(b).localeCompare(when(a)));
}

export function createCommentRecords(options: {
  readonly store: CommentStore;
  readonly reviewId: string;
  readonly onFailure: ((failure: Failure) => void) | null;
}): CommentRecords {
  const { store, reviewId, onFailure } = options;
  const waiting = new Map<string, Waiting>();
  const known = new Map<string, Item>();
  const unsent = new Set<string>();
  const written = new Set<string>();
  const madeOn = new Map<string, Element>();
  let listeners: readonly CommentListener[] = [];

  const durably = (run: () => void): boolean => tolerateStorageQuota(run, onFailure) === null;

  const current = (id: string): Item | null => {
    const stored = store.readItem(reviewId, id);
    const held = waiting.get(id);
    if (!held) return stored;
    return stored ? laidOver(stored, held) : held.item;
  };

  const tell = (item: Item, event: CommentEvent, note?: ChangeNote): void => {
    const element = madeOn.get(item.id) ?? null;
    madeOn.delete(item.id);
    for (const listener of listeners) {
      durably(() => {
        listener(item, event, element, note);
      });
    }
  };

  const write = (item: Item): boolean => {
    const saved = durably(() => {
      store.write(reviewId, item);
    });
    if (!saved) return false;
    known.set(item.id, item);
    written.add(item.id);
    if (item.state === STATE.READY) unsent.delete(item.id);
    return true;
  };

  const tryWaitingAgain = (): void => {
    for (const [id, held] of [...waiting]) {
      const item = current(id) ?? held.item;
      if (!write(item)) continue;
      waiting.delete(id);
      tell(item, "typed");
    }
  };

  const landed = (item: Item, event: CommentEvent, note?: ChangeNote): void => {
    waiting.delete(item.id);
    if (event === "reworded" && item.state === STATE.DRAFT) unsent.add(item.id);
    tell(item, event, note);
    tryWaitingAgain();
  };

  const save = (item: Item, event: CommentEvent, note?: ChangeNote): Kept => {
    known.set(item.id, item);
    if (!write(item)) {
      const sending = event === "ready" || event === "reworded";
      const state = sending ? (current(item.id)?.state ?? STATE.DRAFT) : item.state;
      waiting.set(item.id, { item: { ...item, state }, note: item.note, state, updated_at: item.updated_at });
      return "refused";
    }
    landed(item, event, note);
    return "saved";
  };

  const draft = (page: CommentPage, target: Pick<CommentTarget, "region" | "context">, kind: Item["kind"]): Item => {
    const item = newItem({ kind, state: STATE.DRAFT, note: "", page, region: target.region, context: target.context });
    unsent.add(item.id);
    known.set(item.id, item);
    return item;
  };

  return {
    current,
    save,
    tell: (item, event) => {
      tell(item, event);
    },
    mint: (target, page) => {
      const item = draft(page, target, KIND.COMMENT);
      if (target.element) madeOn.set(item.id, target.element);
      return item;
    },
    mintNote: (page) => draft(page, { region: emptyRegion(), context: emptyContext() }, KIND.NOTE),
    mintReadyNote: (words, page) => {
      if (typeof words !== "string" || !words.trim()) throw new Error("comments.mintReadyNote: words are required");
      const item = newItem({ kind: KIND.NOTE, state: STATE.READY, note: words, page });
      validateItem(item);
      if (!write(item)) return null;
      landed(item, "ready");
      return item;
    },
    append: (id, words) => {
      const addition = words.trim();
      const before = addition ? current(id) : null;
      if (!before || before.reply) return null;
      const existing = (before.note ?? "").trim();
      const next = bumpRev(before, { note: existing ? existing + "\n\n" + addition : addition });
      validateItem(next);
      if (!write(next)) return null;
      landed(next, "reworded");
      return next;
    },
    remove: (id) => {
      const doomed = current(id) ?? known.get(id) ?? null;
      const neverStored = waiting.has(id) && !written.has(id);
      let removed = false;
      const done = durably(() => {
        removed = store.remove(reviewId, id);
      });
      if (!done) return false;
      waiting.delete(id);
      unsent.delete(id);
      known.delete(id);
      written.delete(id);
      removed ||= neverStored;
      if (removed && doomed) tell(doomed, "removed");
      madeOn.delete(id);
      return removed;
    },
    outstanding: () => {
      const stored = store.read(reviewId);
      const ids = new Set(stored.map((item) => item.id));
      const merged = stored.map((item) => {
        const held = waiting.get(item.id);
        return held ? laidOver(item, held) : item;
      });
      for (const [id, held] of waiting) if (!ids.has(id) && !written.has(id)) merged.push(held.item);
      return newestFirst(merged.filter((item) => item.state !== STATE.HANDLED));
    },
    unsaved: () => [...waiting.keys()],
    revisionUnsent: (id) => unsent.has(id),
    onChange: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((each) => each !== listener);
      };
    }
  };
}
