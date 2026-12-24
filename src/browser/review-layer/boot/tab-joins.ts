/*
 * read-when: Changing which records a tab of the rail draws, or what it may ask of the rest.
 */

import { isReplayable } from "../../../domain/item-status.ts";
import * as anchor from "../anchoring/anchor.ts";
import * as blocks from "../anchoring/blocks.ts";
import { shared as highlights } from "../protection/highlight.ts";
import { TAB } from "../rail/rail-names.ts";
import type { TabName } from "../rail/rail-names.ts";
import type { ActiveTabOptions } from "../rail/tabs/active.ts";
import type { DoneTabOptions } from "../rail/tabs/done-types.ts";
import type { EditsTabOptions } from "../rail/tabs/edits.ts";
import { REASON, schedule } from "../review/replay.ts";
import type { Sync } from "../review/sync/sync-types.ts";
import type { Parts } from "./parts.ts";

function paneOf({ rail }: Parts, tab: TabName): HTMLElement {
  const pane = rail.tabBody(tab);
  if (!pane) throw new Error("the rail has no " + tab + " pane to draw in");
  return pane;
}

export function activeTabOptions(parts: Parts): ActiveTabOptions {
  const { pageStore, reviewId, comments, rail, access, loading } = parts;
  return {
    store: pageStore,
    reviewId,
    comments: { ...comments, outstanding: () => loading.admitted(comments.outstanding()) },
    overlay: rail,
    host: paneOf(parts, TAB.ACTIVE),
    isReadOnly: access.isReadOnly
  };
}

export function doneTabOptions(parts: Parts, sync: () => Sync | null): DoneTabOptions {
  const { pageStore, store, book, reviewId, comments, rail, access, loading } = parts;
  return {
    store: {
      ...pageStore,
      write: (review, item) => {
        const written = pageStore.write(review, item);
        book.took(item.id);
        return written;
      }
    },
    allStore: store,
    reviewId,
    comments,
    overlay: rail,
    sync,
    onContinued: (next) => {
      parts.tab.refresh();
      parts.editsTab.refresh();
      if (isReplayable(next)) schedule(REASON.REPLY, { immediate: true });
    },
    isReadOnly: access.isReadOnly,
    coming: loading,
    isHidden: () => rail.isPresenting()
  };
}

export function editsTabOptions(parts: Parts): EditsTabOptions {
  const { pageStore, reviewId, rail, editing, loading } = parts;
  return {
    store: { read: (review) => loading.admitted(pageStore.read(review)) },
    reviewId,
    overlay: rail,
    host: paneOf(parts, TAB.ACTIVE),
    editing,
    washModules: { anchor, blocks, highlight: { shared: highlights } }
  };
}
