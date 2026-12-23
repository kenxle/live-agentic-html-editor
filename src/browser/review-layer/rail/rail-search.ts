/*
 * read-when: A search is lost when the rail is built again, or narrows the wrong tab.
 */

import type { ActiveFilter } from "../storage/preferences.ts";
import type { PaneHead } from "./pane-head.ts";
import { createPaneSearch } from "./pane-search.ts";
import type { PaneSearch } from "./pane-search.ts";
import { TAB, TABS } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";

type ByTab<T> = Readonly<Record<TabName, T>>;
export interface RailSearch {
  set(tab: TabName, typed: string, filter: ActiveFilter): string;
  of(tab: TabName): string;
  filterChanged(filter: ActiveFilter): void;
  mount(win: Window & typeof globalThis, panes: ByTab<HTMLElement>, heads: ByTab<PaneHead>, filter: ActiveFilter): void;
  unmount(): void;
}

export function createRailSearch(): RailSearch {
  const typed: Record<TabName, string> = { [TAB.ACTIVE]: "", [TAB.DONE]: "" };
  const says: Record<TabName, string> = { [TAB.ACTIVE]: "", [TAB.DONE]: "" };
  let watching: ByTab<PaneSearch> | null = null;
  let heads: ByTab<PaneHead> | null = null;

  const of = (tab: TabName): string => (typed[tab].trim() ? typed[tab] : "");

  const draw = (tab: TabName): void => {
    heads?.[tab].drawSearch(typed[tab], says[tab]);
  };

  return {
    of,
    set: (tab, text, filter) => {
      typed[tab] = text;
      draw(tab);
      watching?.[tab].set(text, filter);
      return of(tab);
    },
    filterChanged: (filter) => {
      for (const tab of TABS) watching?.[tab].filterChanged(filter);
    },
    mount: (win, panes, drawn, filter) => {
      heads = drawn;
      const watch = (tab: TabName): PaneSearch => {
        typed[tab] = of(tab);
        draw(tab);
        const search = createPaneSearch(win, (words) => {
          says[tab] = words;
          draw(tab);
        });
        search.watch(panes[tab]);
        search.set(typed[tab], filter);
        return search;
      };
      watching = { [TAB.ACTIVE]: watch(TAB.ACTIVE), [TAB.DONE]: watch(TAB.DONE) };
    },
    unmount: () => {
      for (const tab of TABS) watching?.[tab].stop();
      watching = null;
      heads = null;
    }
  };
}
