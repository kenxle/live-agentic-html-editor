/*
 * read-when: An edit is not saved, is saved and not sent, or is told to the rail at the wrong time.
 */

import { tolerateStorageQuota } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import { STATE } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { isDraft } from "../../../domain/item-status.ts";
import type { UndoneEdits } from "../storage/undone-edits.ts";

export type EditEvent = "typed" | "committed" | "discarded" | "deleted" | "undone" | "reverted";
export type EditListener = (item: Item, event: EditEvent) => void;
export type Kept = "saved" | "refused";
export interface EditPost {
  readonly immediate?: "ready";
  readonly existing?: true;
  readonly withdrawnFromReady?: true;
}
export interface EditSync {
  recordItem: (item: Item, options?: EditPost) => unknown;
  deleteItem: (item: Item) => unknown;
  sendBeforeLeaving?: () => unknown;
  isReadOnly?: () => boolean;
}
export interface EditStore extends UndoneEdits {
  read: (reviewId: string) => readonly Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  write: (reviewId: string, item: Item) => unknown;
  remove: (reviewId: string, id: string) => boolean;
}
export interface EditRecords {
  all: () => readonly Item[];
  current: (id: string) => Item | null;
  open: (item: Item) => Kept;
  save: (item: Item, event: EditEvent, post?: EditPost) => Kept;
  saveNow: (item: Item, event: EditEvent, post: EditPost, onSaved?: () => void) => Kept;
  keep: (item: Item) => Kept;
  drop: (item: Item, event: Extract<EditEvent, "discarded" | "undone">, onSaved?: () => void) => Kept;
  waiting: () => readonly string[];
  retry: () => void;
  onChange: (listener: EditListener) => () => void;
}

interface Afterwards {
  readonly queue: boolean;
  readonly event: EditEvent | null;
  readonly post: EditPost;
  readonly onSaved?: (() => void) | undefined;
}
interface Waiting {
  readonly item: Item;
  readonly then: Afterwards;
}

const NOBODY_HEARS: Afterwards = { queue: false, event: null, post: {} };

function runFieldsOf(item: Item): Partial<Item> {
  return {
    ...(item.new_blocks === undefined ? {} : { new_blocks: item.new_blocks }),
    ...(item.anchor_after_html === undefined ? {} : { anchor_after_html: item.anchor_after_html }),
    ...(item.anchor_tag_after === undefined ? {} : { anchor_tag_after: item.anchor_tag_after }),
    ...(item.placement === undefined ? {} : { placement: item.placement })
  };
}

function laidOver(stored: Item, held: Item): Item {
  const { rev, kind, change, after, after_html, after_history, updated_at } = held;
  const isAnswered = stored.state === STATE.HANDLED || stored.state === STATE.NOT_HANDLED;
  const state = isAnswered && stored.rev >= rev ? stored.state : held.state;
  const laid = { ...stored, ...runFieldsOf(held), rev, kind, change, after, after_html, after_history, updated_at, state };
  if (rev > stored.rev) {
    delete laid.closed_by;
    delete laid.closed_at;
  }
  return laid;
}

export function createEditRecords(options: {
  readonly store: Omit<EditStore, keyof UndoneEdits>;
  readonly reviewId: string;
  readonly sync: Pick<EditSync, "recordItem" | "deleteItem"> | null;
  readonly onFailure: ((failure: Failure) => void) | null;
}): EditRecords {
  const { store, reviewId, sync, onFailure } = options;
  const waiting = new Map<string, Waiting>();
  const takenBackUnsaid = new Set<string>();
  let listeners: readonly EditListener[] = [];

  const durably = (run: () => void): boolean => tolerateStorageQuota(run, onFailure) === null;

  const current = (id: string): Item | null => {
    const stored = store.readItem(reviewId, id);
    const held = waiting.get(id);
    if (!held) return stored;
    return stored ? laidOver(stored, held.item) : held.item;
  };

  const tell = (item: Item, event: EditEvent): void => {
    for (const listener of listeners) {
      durably(() => {
        listener(item, event);
      });
    }
  };

  const queue = (item: Item, post: EditPost): void => {
    const saysTakenBack = takenBackUnsaid.delete(item.id) && isDraft(item);
    const said: EditPost = saysTakenBack ? { ...post, withdrawnFromReady: true } : post;
    durably(() => {
      sync?.recordItem(item, Object.keys(said).length > 0 ? said : undefined);
    });
  };

  const isWritten = (item: Item): boolean =>
    durably(() => {
      store.write(reviewId, item);
    });

  const land = (item: Item, then: Afterwards): boolean => {
    if (!isWritten(item)) return false;
    waiting.delete(item.id);
    if (then.queue) queue(item, then.post);
    then.onSaved?.();
    if (then.event) tell(item, then.event);
    return true;
  };

  const retry = (): void => {
    for (const id of [...waiting.keys()]) {
      const held = waiting.get(id);
      if (held) land(current(id) ?? held.item, held.then);
    }
  };

  const attempt = (item: Item, then: Afterwards): Kept => {
    if (!land(item, then)) return "refused";
    retry();
    return "saved";
  };

  const holding = (item: Item, then: Afterwards): Kept => {
    const kept = attempt(item, then);
    if (kept === "refused") {
      waiting.set(item.id, { item, then });
      if (then.post.withdrawnFromReady) takenBackUnsaid.add(item.id);
    }
    return kept;
  };

  return {
    all: () => {
      const stored = store.read(reviewId);
      const ids = new Set(stored.map((item) => item.id));
      const laid = stored.map((item) => {
        const held = waiting.get(item.id);
        return held ? laidOver(item, held.item) : item;
      });
      return [...laid, ...[...waiting.values()].map(({ item }) => item).filter((item) => !ids.has(item.id))];
    },
    current,
    open: (item) => holding(item, { queue: true, event: null, post: {} }),
    save: (item, event, post = {}) => holding(item, { queue: true, event, post }),
    saveNow: (item, event, post, onSaved) => attempt(item, { queue: true, event, post, onSaved }),
    keep: (item) => holding(item, waiting.get(item.id)?.then ?? NOBODY_HEARS),
    drop: (item, event, onSaved) => {
      const removed = durably(() => {
        store.remove(reviewId, item.id);
      });
      if (!removed) return "refused";
      waiting.delete(item.id);
      takenBackUnsaid.delete(item.id);
      durably(() => {
        sync?.deleteItem(item);
      });
      onSaved?.();
      tell(item, event);
      return "saved";
    },
    waiting: () => [...waiting.keys()],
    retry,
    onChange: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((each) => each !== listener);
      };
    }
  };
}
