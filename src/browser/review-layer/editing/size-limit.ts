/*
 * read-when: The bar says an edit is full too early, too late or not at all.
 */

import { NEW_BLOCKS_MAX, NEW_BLOCKS_MAX_BYTES, RUN_RECORD_MAX_BYTES } from "../../../contract/run-limits.ts";

export const CEILING_WARN_RATIO = 0.9;
export const RUN_BYTES_FACTOR = 8;
export const RUN_BLOCK_OVERHEAD = 96;

export interface RunSize {
  readonly blocks: number;
  readonly bytes: number;
}
export interface EditSize extends RunSize {
  readonly anchorBytes: number;
}
export interface SizeLimit {
  note: (size: EditSize) => void;
  allows: (more: RunSize) => boolean;
  ratio: () => number;
}

const NOTHING: EditSize = { blocks: 0, bytes: 0, anchorBytes: 0 };

export function createSizeLimit(measure: () => number): SizeLimit {
  let size = NOTHING;
  let measured: { readonly at: EditSize; readonly record: number } | null = null;

  const measureNow = (): number => {
    const record = measure();
    measured = { at: size, record };
    return record;
  };
  const estimate = (): number => {
    if (!measured) return measureNow();
    const { at, record } = measured;
    const bytes = Math.max(0, size.bytes - at.bytes) + Math.max(0, size.anchorBytes - at.anchorBytes);
    const blocks = Math.max(0, size.blocks - at.blocks);
    const guess = record + bytes * RUN_BYTES_FACTOR + blocks * RUN_BLOCK_OVERHEAD;
    const passesWarning = guess >= RUN_RECORD_MAX_BYTES * CEILING_WARN_RATIO && record < RUN_RECORD_MAX_BYTES * CEILING_WARN_RATIO;
    return passesWarning || (guess > RUN_RECORD_MAX_BYTES && guess > record) ? measureNow() : guess;
  };
  const fits = (record: number, more: RunSize): boolean =>
    record + more.bytes * RUN_BYTES_FACTOR + more.blocks * RUN_BLOCK_OVERHEAD <= RUN_RECORD_MAX_BYTES;

  return {
    note: (next) => {
      size = next;
      estimate();
    },
    allows: (more) => {
      if (size.blocks + more.blocks > NEW_BLOCKS_MAX || size.bytes + more.bytes > NEW_BLOCKS_MAX_BYTES) return false;
      const guess = estimate();
      return fits(guess, more) || (guess !== measured?.record && fits(measureNow(), more));
    },
    ratio: () =>
      Math.max(size.blocks / NEW_BLOCKS_MAX, size.bytes / NEW_BLOCKS_MAX_BYTES, estimate() / RUN_RECORD_MAX_BYTES)
  };
}
