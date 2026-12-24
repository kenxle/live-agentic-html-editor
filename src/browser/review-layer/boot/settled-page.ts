/*
 * read-when: Marks, the page check or what the agent changed come too early after a load, or not at all.
 */

import { TOOL_ROUND } from "../../../contract/record.ts";
import { isProtected } from "../protection/protect.ts";
import { createCheckOnce } from "../review/check-once.ts";
import { STAMP_LOST_NOTE } from "../review/page-check.ts";
import { noteStableBlocks, takeBlockSnapshot } from "../review/reload/changed-blocks.ts";
import { markWhatChanged } from "../review/reload/changed-marks.ts";
import { repaintMarks } from "./load-joins.ts";
import type { Parts } from "./parts.ts";

export interface SettledPage {
  isSettled: () => boolean;
  settle: () => void;
  check: () => void;
}

export function createSettledPage(parts: Parts): SettledPage {
  const { win, doc, reviewId, book, comments, done, sync, counters, isLocked } = parts;
  let isSettled = false;

  const checkOnce = createCheckOnce({
    body: () => doc.querySelector("body"),
    records: book.all,
    stampCarriable: sync.stampCarriable,
    mayWrite: () => !isLocked(),
    reopen: (id) => {
      done.reopen(id, { note: STAMP_LOST_NOTE, notice: null, tool: TOOL_ROUND.PAGE_CHECK_STAMP, pageCheck: true });
      counters.revertReopens += 1;
    }
  });

  function check(): void {
    if (!isSettled || isLocked()) return;
    counters.revertChecks += 1;
    checkOnce.run();
  }

  return {
    isSettled: () => isSettled,
    check,
    settle: () => {
      try {
        repaintMarks(parts);
      } finally {
        isSettled = true;
      }
      check();
      const painted = markWhatChanged(takeBlockSnapshot(win, reviewId), {
        document: doc,
        comments,
        isProtected
      });
      counters.changesPainted += painted.marked;
      if (painted.texts) noteStableBlocks(painted.texts);
    }
  };
}
