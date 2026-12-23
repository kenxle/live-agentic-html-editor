/*
 * read-when: The counts or the Hold button are drawn too often, or not at all, after the cards change.
 */

import type { HeldNow } from "./held-queue.ts";

export type Changed = "tally" | "record";
export interface RailRefresh {
  batch<T>(run: () => T): T;
  changed(what: Changed): void;
  held(): HeldNow;
  forgetHeld(): void;
}

export function createRefresh(ask: () => HeldNow, draw: (what: Changed) => void): RailRefresh {
  let depth = 0;
  let due: Changed | null = null;
  let asked: HeldNow | null = null;

  return {
    batch: (run) => {
      depth += 1;
      try {
        return run();
      } finally {
        if (depth === 1 && due !== null) {
          const changed = due;
          due = null;
          draw(changed);
        }
        depth -= 1;
        if (depth === 0) asked = null;
      }
    },
    changed: (what) => {
      if (depth === 0) draw(what);
      else if (due !== "record") due = what;
    },
    held: () => {
      if (depth === 0) return ask();
      return (asked ??= ask());
    },
    forgetHeld: () => {
      asked = null;
    }
  };
}
