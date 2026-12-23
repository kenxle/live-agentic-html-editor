/*
 * read-when: Changing how the rail opens, collapses or hides, which tab or filter it shows, or what a reload puts back.
 */

import { isHandEdit } from "../../../contract/record.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { ActiveFilter } from "../storage/preferences.ts";
import type { CardList } from "./card-list.ts";
import { createListeners } from "./listener-list.ts";
import { SEARCH_MISS_ATTR } from "./pane-search.ts";
import type { PopoverGroup } from "./popover.ts";
import { controlIn, firstControl, focusReport, letGo } from "./rail-focus.ts";
import type { RailParts } from "./rail-frame.ts";
import type { RailMemory } from "./rail-memory.ts";
import { morph } from "./rail-morph.ts";
import { FILTER, TAB, isTabName } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import type { RailForTests } from "./rail-options.ts";
import type { RailSearch } from "./rail-search.ts";
import type { RailSize } from "./rail-size.ts";
import type { RailCards, RailEvents, RailFrame } from "./rail-types.ts";

export interface RailViewHost {
  readonly memory: RailMemory;
  readonly popovers: PopoverGroup;
  readonly highlights: Pick<Highlights, "setHidden">;
  readonly search: RailSearch;
  readonly size: RailSize;
  readonly startsHidden: boolean;
  parts(): RailParts | null;
  cards(): CardList;
  drawTally(): void;
}
type FromFrame = Pick<
  RailFrame,
  | "isCollapsed"
  | "setPresenting"
  | "isPresenting"
  | "selectTab"
  | "currentTab"
  | "tabBody"
  | "setTabNewCount"
  | "tabNewCount"
  | "setActiveFilter"
  | "focusFirstControl"
  | "focusedControl"
  | "releaseFocus"
  | "activeElementInfo"
  | "railState"
  | "applyRailState"
>;
export interface RailView
  extends FromFrame,
    Pick<RailEvents, "onTabSelect" | "onCollapse" | "onPresent">,
    Pick<RailCards, "revealCard">,
    Pick<RailForTests, "currentFilter" | "setSearch" | "searchFor" | "pillNewCount"> {
  readonly fresh: Readonly<Record<TabName, number>>;
  setCollapsed(collapsed: boolean, keep: boolean): boolean;
  asTheReviewerKeepsIt(): void;
  drawCollapsed(): void;
}

const FILTERS: readonly unknown[] = Object.values(FILTER);

function tabNamed(tab: unknown, asker: string): TabName {
  if (tab === "edits") return TAB.ACTIVE;
  if (!isTabName(tab)) throw new Error(asker + ": unknown tab " + String(tab));
  return tab;
}

export function createRailView(host: RailViewHost): RailView {
  const { memory, popovers, highlights, search, size } = host;
  const tabbed = createListeners<[TabName]>();
  const folded = createListeners<[boolean]>();
  const presented = createListeners<[boolean]>();
  const fresh: Record<TabName, number> = { [TAB.ACTIVE]: 0, [TAB.DONE]: 0 };
  let tab: TabName = TAB.ACTIVE;
  let collapsed = memory.read().collapsed;
  let presenting = host.startsHidden || memory.read().present;

  function drawCollapsed(): void {
    size.show(collapsed);
  }

  function setCollapsed(next: boolean, keep: boolean): boolean {
    const parts = host.parts();
    const turned = next !== collapsed;
    collapsed = next;
    if (keep) memory.change({ collapsed });
    if (collapsed) popovers.closeAll();
    if (parts && turned) morph(parts.rail, parts.pill.node, drawCollapsed);
    else drawCollapsed();
    if (!collapsed) host.cards().paneShown();
    folded.tell(collapsed);
    return collapsed;
  }

  function releaseFocus(): boolean {
    const parts = host.parts();
    return parts !== null && letGo(parts.shadow);
  }

  function selectTab(next: TabName | "edits"): TabName {
    tab = tabNamed(next, "selectTab");
    tabbed.tell(tab);
    host.drawTally();
    host.cards().paneShown();
    return tab;
  }

  function setActiveFilter(filter: ActiveFilter): ActiveFilter {
    if (!FILTERS.includes(filter)) throw new Error("setActiveFilter: unknown filter " + filter);
    if (memory.read().filter !== filter) memory.change({ filter });
    host.drawTally();
    host.cards().paneShown();
    return filter;
  }

  function setSearch(name: TabName | "edits", text: string | null): string {
    const now = search.set(tabNamed(name, "setSearch"), text ?? "", memory.read().filter);
    host.cards().paneShown();
    return now;
  }

  function focusCard(id: string | null | undefined): string | null {
    const node = id ? host.cards().cardNode(id) : null;
    if (!id || !node) return null;
    node.tabIndex = -1;
    node.scrollIntoView({ block: "nearest" });
    node.focus();
    return id;
  }

  return {
    fresh,
    setCollapsed,
    drawCollapsed,
    releaseFocus,
    selectTab,
    setActiveFilter,
    setSearch,
    asTheReviewerKeepsIt: () => {
      setCollapsed(memory.read().collapsed, false);
    },
    isCollapsed: () => collapsed,
    isPresenting: () => presenting,
    setPresenting: (next = !presenting) => {
      if (next === presenting) return presenting;
      presenting = next;
      if (presenting) {
        popovers.closeAll();
        releaseFocus();
      }
      memory.change({ present: presenting });
      highlights.setHidden(presenting);
      if (!presenting) host.cards().paneShown();
      presented.tell(presenting);
      return presenting;
    },
    currentTab: () => tab,
    tabBody: (name) => host.parts()?.panes[tabNamed(name, "tabBody")] ?? null,
    setTabNewCount: (name, count) => {
      const of = tabNamed(name, "setTabNewCount");
      const next = count > 0 ? Math.floor(count) : 0;
      if (fresh[of] !== next) {
        fresh[of] = next;
        host.drawTally();
      }
      return next;
    },
    tabNewCount: (name) => fresh[name],
    pillNewCount: () => fresh.active + fresh.done,
    currentFilter: () => memory.read().filter,
    searchFor: (name) => search.of(name),
    revealCard: (id) => {
      const card = host.cards().getCard(id);
      const { filter } = memory.read();
      if (!card) return filter;
      if (host.cards().cardNode(id)?.hasAttribute(SEARCH_MISS_ATTR)) setSearch(card.pane, "");
      const hides = isHandEdit(card.item) ? FILTER.COMMENTS : FILTER.EDITS;
      return filter === hides ? setActiveFilter(FILTER.ALL) : filter;
    },
    focusFirstControl: () => {
      const parts = host.parts();
      if (!parts || collapsed || presenting) return false;
      const node = firstControl(parts.panes[tab], parts.rail);
      node?.focus();
      return node !== null && parts.shadow.activeElement === node;
    },
    focusedControl: () => {
      const parts = host.parts();
      return parts && controlIn(parts.shadow, parts.rail, parts.panes[tab]);
    },
    activeElementInfo: () => focusReport(host.parts()?.shadow.activeElement ?? null, host.cards().focusedCardId()),
    railState: () => ({
      collapsed,
      tab,
      scroll: Math.round(host.parts()?.panes[tab].scrollTop ?? 0),
      focused: host.cards().focusedCardId()
    }),
    applyRailState: (state) => {
      const wanted = state ?? {};
      const collapses = typeof wanted.collapsed === "boolean";
      if (wanted.collapsed !== undefined && collapses) setCollapsed(wanted.collapsed, false);
      const chosen = isTabName(wanted.tab) ? selectTab(wanted.tab) : null;
      const pane = host.parts()?.panes[tab];
      const { scroll } = wanted;
      const scrolls = pane !== undefined && scroll !== undefined && scroll >= 0;
      if (scrolls) pane.scrollTop = scroll;
      return { collapsed: collapses, tab: chosen, scroll: scrolls, focused: focusCard(wanted.focused) };
    },
    onTabSelect: tabbed.add,
    onCollapse: folded.add,
    onPresent: presented.add
  };
}
