/*
 * read-when: The search finds the wrong cards, or misses a card that changed.
 */

import type { ActiveFilter } from "../storage/preferences.ts";
import { setAttribute } from "./elements.ts";
import { FILTER, HAND_EDIT_ATTR } from "./rail-names.ts";

export const SEARCH_MISS_ATTR = "data-lahe-search-miss";
const SEARCHING_ATTR = "data-lahe-searching";
const LISTED = ".card, .lahe-rail-othercard";
const UNREAD = "button,textarea,input,select,style,time,.card__state,.statemenu";

export function searchMatches(text: string | null | undefined, query: string | null | undefined): boolean {
  const wanted = (query ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!wanted) return true;
  return (text ?? "").replace(/\s+/g, " ").toLowerCase().includes(wanted);
}

export function searchEmptyText(query: string): string {
  return "Nothing here matches “" + query + "”.";
}

export interface PaneSearch {
  set(query: string, filter: ActiveFilter): string;
  filterChanged(filter: ActiveFilter): void;
  watch(pane: HTMLElement): void;
  stop(): void;
}

const SHOWN: Readonly<Record<ActiveFilter, string>> = {
  [FILTER.ALL]: ".card:not([data-lahe-blank]), .lahe-rail-othercard",
  [FILTER.COMMENTS]: ".card:not([data-lahe-blank]):not([" + HAND_EDIT_ATTR + "]), .lahe-rail-othercard:not(.card)",
  [FILTER.EDITS]: ".card:not([data-lahe-blank])[" + HAND_EDIT_ATTR + "]"
};

function hit(selectors: string): string {
  return selectors
    .split(", ")
    .map((selector) => selector + ":not([" + SEARCH_MISS_ATTR + "])")
    .join(", ");
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

export function createPaneSearch(win: Window & typeof globalThis, says: (words: string) => void): PaneSearch {
  let pane: HTMLElement | null = null;
  let query = "";
  let filter: ActiveFilter = FILTER.ALL;
  let observer: MutationObserver | null = null;

  function wordsOf(node: Element): string {
    const walker = win.document.createTreeWalker(node, win.NodeFilter.SHOW_TEXT);
    const words: string[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.parentElement?.closest(UNREAD)) words.push(text.nodeValue ?? "");
    }
    return words.join(" ");
  }

  function match(node: Element): void {
    setAttribute(node, SEARCH_MISS_ATTR, searchMatches(wordsOf(node), query) ? null : "true");
  }

  function touched(records: readonly MutationRecord[]): Set<Element> {
    const changed = new Set<Element>();
    for (const record of records) {
      const at = isElement(record.target) ? record.target : record.target.parentElement;
      const card = at?.closest(LISTED);
      if (card && pane?.contains(card)) {
        changed.add(card);
        continue;
      }
      for (const added of record.addedNodes) {
        if (!isElement(added) || !pane?.contains(added)) continue;
        if (added.matches(LISTED)) changed.add(added);
        for (const inside of added.querySelectorAll(LISTED)) changed.add(inside);
      }
    }
    return changed;
  }

  function judge(): void {
    if (!pane) return;
    const none = query !== "" && pane.querySelector(SHOWN[FILTER.ALL]) !== null && pane.querySelector(hit(SHOWN[filter])) === null;
    says(none ? searchEmptyText(query.trim()) : "");
  }

  function changed(records: readonly MutationRecord[]): void {
    for (const card of touched(records)) match(card);
    judge();
  }

  function stop(): void {
    observer?.disconnect();
    observer = null;
  }

  function apply(): void {
    if (!pane) return;
    if (!query) {
      stop();
      if (!pane.hasAttribute(SEARCHING_ATTR)) return;
      pane.removeAttribute(SEARCHING_ATTR);
      for (const card of pane.querySelectorAll("[" + SEARCH_MISS_ATTR + "]")) card.removeAttribute(SEARCH_MISS_ATTR);
      says("");
      return;
    }
    if (!observer) {
      observer = new win.MutationObserver(changed);
      observer.observe(pane, { childList: true, subtree: true, characterData: true });
    }
    setAttribute(pane, SEARCHING_ATTR, "true");
    for (const card of pane.querySelectorAll(LISTED)) match(card);
    judge();
  }

  return {
    set: (typed, picked) => {
      query = typed.trim() ? typed : "";
      filter = picked;
      apply();
      return query;
    },
    filterChanged: (picked) => {
      filter = picked;
      if (!query) return;
      changed(observer?.takeRecords() ?? []);
    },
    watch: (next) => {
      stop();
      pane = next;
      apply();
    },
    stop
  };
}
