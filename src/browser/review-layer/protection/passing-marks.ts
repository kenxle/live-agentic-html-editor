/*
 * read-when: The "show me where" or changed-text wash is too short, too long, or does not go away.
 */

import { NAME } from "./highlight-names.ts";
import type { HighlightName } from "./highlight-names.ts";
import type { PaintedRanges } from "./painted-ranges.ts";

export interface MarkClock {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
  requestAnimationFrame(run: () => void): number;
  cancelAnimationFrame(frame: number): void;
}
export interface PassingMarks<R> {
  emphasize: (range: R) => void;
  clearEmphasis: () => void;
  emphasisRange: () => R | null;
  markChanged: (key: string, range: R) => void;
  changedKeys: () => readonly string[];
  removeAll: () => void;
}

interface Step {
  readonly at: number;
  readonly name: HighlightName;
}
interface Batch {
  readonly ids: Set<string>;
  readonly frame: number;
  timers: readonly number[];
}

export const CHANGED_MS = 2500 as const;
const EMPHASIS_MS = 1500;
const EMPHASIS_ID = "__lahe_emphasis__";
const CHANGED_PREFIX = "__lahe_changed__:";
const FADES: readonly Step[] = [
  { at: 0.55, name: NAME.CHANGED_FADING },
  { at: 0.8, name: NAME.CHANGED_FAINT }
];

export function createPassingMarks<R>(
  painted: PaintedRanges<R>,
  clock: MarkClock,
  reducedMotion: () => boolean
): PassingMarks<R> {
  const batchOf = new Map<string, Batch>();
  let waitingChanged: Batch | null = null;

  const stop = (batch: Batch): void => {
    clock.cancelAnimationFrame(batch.frame);
    for (const timer of batch.timers) clock.clearTimeout(timer);
    if (batch === waitingChanged) waitingChanged = null;
  };

  const leave = (id: string): boolean => {
    const batch = batchOf.get(id);
    if (batch) {
      batchOf.delete(id);
      batch.ids.delete(id);
      if (batch.ids.size === 0) stop(batch);
    }
    return painted.clear(id);
  };

  const start = (batch: Batch, hold: number, fades: readonly Step[]): void => {
    const timers = fades.map(({ at, name }) =>
      clock.setTimeout(() => {
        for (const id of batch.ids) {
          const range = painted.rangeFor(id);
          if (range !== null) painted.paint(id, range, name);
        }
      }, Math.round(hold * at))
    );
    timers.push(
      clock.setTimeout(() => {
        for (const id of [...batch.ids]) leave(id);
      }, hold)
    );
    batch.timers = timers;
  };

  const newBatch = (hold: number, fades: () => readonly Step[]): Batch => {
    const batch: Batch = {
      ids: new Set(),
      timers: [],
      frame: clock.requestAnimationFrame(() => {
        if (batch === waitingChanged) waitingChanged = null;
        start(batch, hold, fades());
      })
    };
    return batch;
  };

  const join = (id: string, batch: Batch): void => {
    batch.ids.add(id);
    batchOf.set(id, batch);
  };

  const clearEmphasis = (): void => {
    leave(EMPHASIS_ID);
  };

  return {
    emphasize: (range) => {
      clearEmphasis();
      painted.paint(EMPHASIS_ID, range, NAME.EMPHASIS);
      join(
        EMPHASIS_ID,
        newBatch(EMPHASIS_MS, () => [])
      );
    },
    clearEmphasis,
    emphasisRange: () => painted.rangeFor(EMPHASIS_ID),
    markChanged: (key, range) => {
      const id = CHANGED_PREFIX + key;
      leave(id);
      painted.paint(id, range, NAME.CHANGED);
      waitingChanged ??= newBatch(CHANGED_MS, () => (reducedMotion() ? [] : FADES));
      join(id, waitingChanged);
    },
    changedKeys: () =>
      [...batchOf.keys()].filter((id) => id.startsWith(CHANGED_PREFIX)).map((id) => id.slice(CHANGED_PREFIX.length)),
    removeAll: () => {
      for (const id of [...batchOf.keys()]) leave(id);
    }
  };
}
