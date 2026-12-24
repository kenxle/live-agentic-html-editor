/*
 * read-when: A button of the rail does nothing, or a card or Present mode does not reach the page.
 */

import { canClose, closeItem } from "../../../domain/lifecycle.ts";
import { shared as highlights } from "../protection/highlight.ts";
import { PDF } from "../rail/head-words.ts";
import { TAB } from "../rail/rail-names.ts";
import { locate } from "../review/replay.ts";
import { endReview, takeReviewHere } from "../review/review-ends.ts";
import { showOnPage } from "../review/show-place.ts";
import { repaintMarks } from "./load-joins.ts";
import type { Parts } from "./parts.ts";

function joinActions({ reviewId, thisPage, store, rail, comments, access, loading, sync, exporter, editsTab }: Parts): void {
  rail.onAction("takeover", () =>
    takeReviewHere({ reviewId, store, sync, rail, isReadOnly: access.isReadOnly, onFailure: (failure) => void rail.failures.add(failure) })
  );
  rail.onAction("copy", exporter.copyReview);
  rail.onAction("export", exporter.exportReview);
  rail.onAction(PDF.ACTION, () => {
    if (access.isReadOnly()) return null;
    const asked = comments.mintReadyNote(PDF.REQUEST, thisPage.now());
    rail.selectTab(TAB.ACTIVE);
    return asked;
  });
  rail.onAction("hold-release", () => sync.flush({ force: true }));
  rail.onAction("end", () =>
    endReview({
      records: () => store.read(reviewId),
      sync,
      rail,
      edits: () => {
        loading.finishNow();
        return editsTab;
      }
    })
  );
}

function joinPresenting(parts: Parts): void {
  const { rail, access, done, zoom } = parts;
  rail.onPresent((presenting) => {
    if (presenting) {
      zoom.close();
      zoom.hideButton();
    }
    access.present(presenting);
    if (presenting) return;
    repaintMarks(parts);
    done.toastWaiting();
    done.sweepNeglected();
    parts.conflictToasts.sync();
  });
}

function joinCards({ doc, reviewId, pageStore, rail, access, after }: Parts): void {
  rail.onCardClose((id) => {
    if (access.isReadOnly()) return;
    const item = pageStore.readItem(reviewId, id);
    if (item && canClose(item)) after.closed(closeItem(item, new Date().toISOString()));
  });
  rail.onCardActivate((id) => {
    showOnPage(id, { document: doc, highlights, locate, item: (itemId) => pageStore.readItem(reviewId, itemId) });
  });
}

export function joinRail(parts: Parts): void {
  joinActions(parts);
  joinPresenting(parts);
  joinCards(parts);
  parts.rail.onSendKey(parts.comments.refreshSendKeyLabels);
}
