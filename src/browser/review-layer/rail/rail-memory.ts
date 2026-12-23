/*
 * read-when: The rail forgets a setting, or adding one.
 */

import { ACTIVE_FILTER } from "../storage/preferences.ts";
import type { Preferences, RailPreferences } from "../storage/preferences.ts";

export interface RailMemory {
  read(): RailPreferences;
  change(next: Partial<RailPreferences>): void;
}

const FRESH: RailPreferences = {
  collapsed: false,
  pill: null,
  width: null,
  present: false,
  cards: {},
  filter: ACTIVE_FILTER.ALL
};

export function createRailMemory(
  store: Pick<Preferences, "readUiPreferences" | "writeUiPreferences"> | null,
  reviewId: string | null
): RailMemory {
  let kept = store && reviewId ? store.readUiPreferences(reviewId) : FRESH;
  return {
    read: () => kept,
    change: (next) => {
      kept = { ...kept, ...next };
      if (store && reviewId) store.writeUiPreferences(reviewId, kept);
    }
  };
}
