/*
 * read-when: A tab's badge or a card's "new" mark is wrong.
 */

import type { Item } from "../../../../contract/record.ts";
import { paneForItem } from "../card-place.ts";
import { CARD_UNREAD_ATTR, CARD_UNSEEN_ATTR, TABS } from "../rail-names.ts";
import type { TabName } from "../rail-names.ts";
import type { Rail } from "../rail-types.ts";
import { unreadByTab } from "./read-marks.ts";
import type { ReadMarkBook, UnreadByTab } from "./read-marks.ts";

export interface Visits {
  arrive(tab: TabName, items: readonly Item[]): void;
  leave(): void;
  opened(id: string, items: readonly Item[]): void;
  folded(id: string, items: readonly Item[]): void;
  paint(items: readonly Item[]): ReadonlySet<string>;
  isWatching(tab: TabName): boolean;
  unseen(): UnreadByTab;
  fresh(): { readonly tab: TabName | null; readonly ids: readonly string[] };
  marked(): readonly string[];
  drop(): void;
}

function setMark(node: HTMLElement, name: string, on: boolean): void {
  if ((node.getAttribute(name) === "true") === on) return;
  if (on) node.setAttribute(name, "true");
  else node.removeAttribute(name);
}

export function createVisits(
  rail: Pick<Rail, "cardNode" | "currentTab" | "isCollapsed" | "isCardCollapsed" | "setTabNewCount">,
  marks: ReadMarkBook
): Visits {
  let unseen: UnreadByTab = {};
  let visited: TabName | null = null;
  let fresh = new Set<string>();
  let marked: ReadonlySet<string> = new Set();

  function wear(id: string, seen: boolean, unread: boolean): void {
    const card = rail.cardNode(id);
    if (card === null) return;
    setMark(card, CARD_UNSEEN_ATTR, seen);
    setMark(card, CARD_UNREAD_ATTR, unread);
  }

  function leave(): void {
    visited = null;
    fresh = new Set();
  }

  return {
    arrive: (tab, items) => {
      visited = tab;
      fresh = new Set(unreadByTab(items, marks.marks())[tab] ?? []);
      marks.read(items, (item) => paneForItem(item) === tab && !rail.isCardCollapsed(item.id));
    },
    leave,
    opened: (id, items) => {
      marks.read(items, (item) => item.id === id);
    },
    folded: (id, items) => {
      const unread = Object.values(unreadByTab(items, marks.marks())).some((ids) => ids.includes(id));
      if (!unread) fresh.delete(id);
    },
    paint: (items) => {
      unseen = unreadByTab(items, marks.marks());
      const unread = new Set(TABS.flatMap((tab) => unseen[tab] ?? []));
      const wearing = new Set([...unread, ...fresh]);
      for (const id of marked) if (!wearing.has(id)) wear(id, false, false);
      for (const id of wearing) wear(id, true, unread.has(id));
      marked = wearing;
      for (const tab of TABS) rail.setTabNewCount(tab, unseen[tab]?.length ?? 0);
      return unread;
    },
    isWatching: (tab) => rail.currentTab() === tab && !rail.isCollapsed(),
    unseen: () => unseen,
    fresh: () => ({ tab: visited, ids: [...fresh] }),
    marked: () => [...marked],
    drop: () => {
      for (const id of marked) wear(id, false, false);
      marked = new Set();
      unseen = {};
      leave();
    }
  };
}
