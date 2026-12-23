/*
 * read-when: The rail comes back in the wrong state after a reload.
 */

import { isTabName } from "../../rail/rail-names.ts";
import type { TabName } from "../../rail/rail-names.ts";
import type { RailState } from "../../rail/rail-types.ts";
import { createTabMemory } from "./tab-memory.ts";
import type { TabWindow } from "./tab-memory.ts";

export const RAIL_MARKER_KEY = "lahe.rail.v1";
export const RAIL_MARKER_VERSION = 1;

export type RestoredRail = Omit<RailState, "tab"> & { readonly tab: TabName | null };

const marker = createTabMemory<RestoredRail>({
  key: RAIL_MARKER_KEY,
  version: RAIL_MARKER_VERSION,
  parse: (stored) => ({
    collapsed: stored["collapsed"] === true,
    tab: isTabName(stored["tab"]) ? stored["tab"] : null,
    scroll: typeof stored["scroll"] === "number" ? stored["scroll"] : 0,
    focused: typeof stored["focused"] === "string" && stored["focused"] !== "" ? stored["focused"] : null
  })
});

export function saveRailForReload(win: TabWindow, review: string, state: RailState): boolean {
  return marker.save(win, review, {
    collapsed: state.collapsed,
    tab: state.tab,
    scroll: Number.isFinite(state.scroll) ? state.scroll : 0,
    focused: state.focused
  });
}

export function restoreRailAfterReload(win: TabWindow, review: string): RestoredRail | null {
  return marker.take(win, review);
}
