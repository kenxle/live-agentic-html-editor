/*
 * read-when: The rail says "Stored" when it should not.
 */

import { STATUS } from "../../rail/rail-names.ts";
import type { StorageStatus } from "../../rail/rail-names.ts";

export const STORED_GRACE_MS = 10000;

export interface StorageFacts {
  readonly now: number;
  readonly shown: StorageStatus | null;
  readonly connectionFailed: boolean;
  readonly heard: boolean;
  readonly queued: number;
  readonly dueSince: number | null;
}

export function storageStatus({ now, shown, connectionFailed, heard, queued, dueSince }: StorageFacts): StorageStatus {
  if (connectionFailed) return STATUS.KEPT_LOCALLY;
  if (!heard) return STATUS.KEPT_UNCONFIRMED;
  if (queued === 0) return STATUS.STORED;
  const overdue = dueSince !== null && now - dueSince >= STORED_GRACE_MS;
  return shown === STATUS.STORED && !overdue ? STATUS.STORED : STATUS.KEPT_UNCONFIRMED;
}

export interface StatusLine {
  refresh: () => void;
  again: () => void;
  now: () => StorageStatus | null;
  stop: () => void;
}

export function createStatusLine(options: {
  readonly facts: () => Omit<StorageFacts, "now" | "shown">;
  readonly onStatus: (status: StorageStatus) => void;
}): StatusLine {
  let shown: StorageStatus | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function stop(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function again(): void {
    if (shown === null) return;
    try {
      options.onStatus(shown);
    } catch {
      return;
    }
  }

  function refresh(): void {
    stop();
    const now = Date.now();
    const facts = options.facts();
    const next = storageStatus({ ...facts, now, shown });
    if (next === STATUS.STORED && facts.queued > 0 && facts.dueSince !== null) {
      timer = setTimeout(refresh, facts.dueSince + STORED_GRACE_MS - now);
    }
    if (next === shown) return;
    shown = next;
    again();
  }

  return { refresh, again, now: () => shown, stop };
}
