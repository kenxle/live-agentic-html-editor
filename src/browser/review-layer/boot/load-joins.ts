/*
 * read-when: Changing what a piece of the load does, or what a remount reads and draws again.
 */

import { beginReading, REASON, schedule } from "../review/replay.ts";
import { blockTextsIn } from "../review/reload/block-scan.ts";
import { noteStableBlocks } from "../review/reload/changed-blocks.ts";
import { clearOthers, repaintOpen } from "../review/show-place.ts";
import type { LoadWork } from "./loading.ts";
import type { Parts } from "./parts.ts";

export function sayError(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

export function noteBlocks(doc: Document): void {
  noteStableBlocks(blockTextsIn(doc));
}

export function loadWork(parts: Parts): LoadWork {
  const { doc, book, rail, comments } = parts;
  const firstPass = (): void => {
    parts.cardsByName.together(() => {
      schedule(REASON.BOOT, { immediate: true });
    });
  };
  return {
    records: book.all,
    readPage: beginReading,
    placeEdits: firstPass,
    placeAll: firstPass,
    readBlocks: () => {
      noteBlocks(doc);
    },
    paint: (items, hasTime) => repaintOpen(items, { document: doc, comments, hasTime }),
    drawCards: (items) => {
      rail.batchCards(() => {
        parts.tab.drawNew(items);
        parts.done.drawNew(items);
        parts.editsTab.drawNew(items);
      });
    },
    refreshCards: () => {
      rail.batchCards(() => {
        parts.tab.refresh();
        parts.done.refresh();
        parts.editsTab.refresh();
      });
    },
    failed: sayError
  };
}

function readRecords({ book, rail, loading }: Parts): void {
  book.reread();
  rail.expectCards(loading.again());
}

export function repaintMarks({ doc, book, comments, loading }: Parts): void {
  repaintOpen(loading.marked(book.all()), { document: doc, comments });
}

export function followPage(parts: Parts): void {
  if (!parts.thisPage.moved()) return;
  readRecords(parts);
  parts.tab.refresh();
}

export function merge(parts: Parts): void {
  readRecords(parts);
  parts.done.refresh();
  parts.tab.refresh();
  parts.editsTab.refresh();
  clearOthers(parts.book.all(), parts.comments);
  repaintMarks(parts);
  parts.counters.merges += 1;
}
