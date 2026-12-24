/*
 * read-when: Changing what happens when this window loses the review, gets it back, or may be written in.
 */

import { REASON, schedule } from "../review/replay.ts";
import type { AccessParts } from "./access.ts";
import { pageOf } from "./parts.ts";
import type { Parts } from "./parts.ts";

export function accessParts(parts: Parts): AccessParts {
  const { rail, comments } = parts;
  return {
    isPresenting: () => rail.isPresenting(),
    armComments: () => {
      comments.bind(pageOf(parts));
      parts.tab.ensureNoteBox();
    },
    armEdits: () => {
      parts.editing.bind(pageOf(parts));
    },
    disarmGestures: () => {
      comments.closeAll();
      comments.unbind();
      parts.editing.teardown();
    },
    lockCards: () => {
      rail.failures.clear("SECOND_WINDOW_REFUSED");
      parts.done.setReadOnly();
      parts.tab.setReadOnly();
      rail.setPdfEnabled(!parts.access.isReadOnly());
    },
    showRefusal: (info) => {
      rail.showRefusal(info);
    },
    hideRefusal: () => {
      rail.hideRefusal();
    },
    heldAgain: () => {
      commitDrafts(parts);
      parts.settledPage.check();
      parts.conflictToasts.sync();
    }
  };
}

export function commitDrafts({ editing }: Parts): void {
  if (editing.recoverWithdrawn().length > 0) schedule(REASON.BOOT);
}
