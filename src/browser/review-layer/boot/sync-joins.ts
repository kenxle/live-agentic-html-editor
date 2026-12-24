/*
 * read-when: Changing what the page does with an answer, a status, a refusal or a rebuilt page.
 */

import { EVENT } from "../../../contract/events.ts";
import { tolerateStorageQuota } from "../../../contract/failures.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import type { Item } from "../../../contract/record.ts";
import { REPLY_STATUSES } from "../../../contract/replies.ts";
import { STATUS } from "../rail/rail-names.ts";
import type { StorageStatus } from "../rail/rail-names.ts";
import { REASON, paintChoices, schedule } from "../review/replay.ts";
import type { PolledEvent } from "../review/sync/reply-poll.ts";
import type { SyncOptions } from "../review/sync/sync-types.ts";
import { commitDrafts } from "./access-joins.ts";
import { merge } from "./load-joins.ts";
import { asksForOldRecords, bringOldRecords } from "./old-address.ts";
import type { Parts } from "./parts.ts";

function tellUndone(parts: Parts, { event, accepted, item, rev, reply }: PolledEvent): void {
  if (event !== EVENT.REPLY_FOLDED || accepted !== true || typeof item !== "string") return;
  const said = isJsonObject(reply) ? reply["status"] : null;
  parts.editing.replyAfterUndo(item, rev, REPLY_STATUSES.find((status) => status === said) ?? null);
}

export function syncOptions(parts: Parts, noteStatus: (status: StorageStatus) => void): SyncOptions {
  const { reviewId, config, store, rail, comments, activity, access } = parts;
  return {
    review: reviewId,
    token: config.token ?? undefined,
    helperOrigin: config.helper,
    store,
    onStatus: (status) => {
      noteStatus(status);
      rail.setStatusLine(status);
      paintChoices();
    },
    onAgentLiveness: (answer) => {
      rail.setAgentLiveness(answer);
    },
    onStampCarriable: () => {
      queueMicrotask(() => {
        parts.settledPage.check();
      });
    },
    onFailure: (failure) => {
      rail.failures.add(failure);
    },
    onRecovered: (code) => {
      rail.failures.clear(code);
    },
    onLimit: (text) => {
      rail.setLimitNote(text);
    },
    onAcknowledged: () => {
      paintChoices();
    },
    onItemRefused: (id) => {
      rail.refreshCard(id);
    },
    onRefused: access.lost,
    onHeld: access.held,
    onReplies: (events) => {
      for (const event of events) tellUndone(parts, event);
      parts.done.applyReplies(events);
      paintChoices();
      parts.tab.refresh();
      parts.styleDesk.refresh();
    },
    isBusy: () =>
      parts.editing.isEditing() ||
      parts.editing.waiting().length > 0 ||
      comments.busyBoxes().length > 0 ||
      activity.isRecent(),
    railState: () => parts.railState(),
    onPageChanged: () => {
      parts.owedScan.take();
      rail.setStatusLine(STATUS.PAGE_RELOADING);
    }
  };
}

function adopt({ store, reviewId, rail }: Parts, records: readonly Item[]): readonly Item[] {
  let adopted: readonly Item[] = [];
  tolerateStorageQuota(() => {
    adopted = store.adopt(reviewId, records);
  }, (failure) => {
    rail.failures.add(failure);
  });
  return adopted;
}

export function startSync(parts: Parts): void {
  const { sync, done, tab, counters, config, win, thisPage, isLocked } = parts;
  const claimed = sync.start();
  void claimed.then(done.readOpenTab);
  void claimed.then((lock) => {
    if (lock.acquired && !isLocked()) commitDrafts(parts);
  });
  if (!asksForOldRecords(win.location.hostname, config)) return;
  void bringOldRecords({
    read: sync.readRecords,
    mayWrite: () => !isLocked() && !sync.isReadOnly(),
    isHere: thisPage.holds,
    adopt: (records) => adopt(parts, records),
    showOthers: (groups) => {
      counters.othersShown = tab.showOthers(groups);
    },
    adopted: (items) => {
      counters.adopted += items.length;
      merge(parts);
      schedule(REASON.BOOT);
    }
  });
}
