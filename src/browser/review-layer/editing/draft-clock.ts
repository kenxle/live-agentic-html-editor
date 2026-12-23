/*
 * read-when: Changing how often a long edit is saved while typing.
 */

export const DRAFT_DEFER_BYTES = 16384;
export const DRAFT_IDLE_MS = 300;
export const DRAFT_MAX_WAIT_MS = 1500;

export interface EditClock {
  now(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
}
export interface DraftClock {
  key: (bytes: number, mustSaveNow: boolean) => void;
  flush: () => void;
  cancel: () => void;
  isWaiting: () => boolean;
}

export function createDraftClock(clock: EditClock, save: () => void): DraftClock {
  let waiting: { readonly timer: number; readonly since: number } | null = null;

  const cancel = (): void => {
    if (waiting) clock.clearTimeout(waiting.timer);
    waiting = null;
  };
  const saveNow = (): void => {
    cancel();
    save();
  };

  return {
    key: (bytes, mustSaveNow) => {
      const since = waiting?.since ?? clock.now();
      if (bytes < DRAFT_DEFER_BYTES || mustSaveNow || clock.now() - since >= DRAFT_MAX_WAIT_MS) {
        saveNow();
        return;
      }
      cancel();
      waiting = { timer: clock.setTimeout(saveNow, DRAFT_IDLE_MS), since };
    },
    flush: () => {
      if (waiting) saveNow();
    },
    cancel,
    isWaiting: () => waiting !== null
  };
}
