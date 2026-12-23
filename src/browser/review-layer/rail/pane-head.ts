/*
 * read-when: Changing the search box or the filter button.
 */

import type { ActiveFilter } from "../storage/preferences.ts";
import { maker, setAttribute, setHidden, setText } from "./elements.ts";
import { FILTER_ICON } from "./icons.ts";
import type { PopoverGroup } from "./popover.ts";
import { FILTER } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";

export const SEARCH_PLACEHOLDER = "Search";
export const FILTER_LABEL: Readonly<Record<ActiveFilter, string>> = { all: "All", comments: "Comments", edits: "Edits" };
export const FILTER_EMPTY: Readonly<Record<Exclude<ActiveFilter, "all">, string>> = {
  comments: "No comments here. Pick All to see your hand edits too.",
  edits: "No hand edits here. Pick All to see your comments too."
};

export interface PaneHead {
  readonly node: HTMLElement;
  readonly notes: readonly HTMLElement[];
  drawFilter(filter: ActiveFilter): void;
  drawSearch(typed: string, says: string): void;
  isFilterOpen(): boolean;
}

const SEARCH_LABEL = "Search the threads in this tab";

export function createPaneHead(
  doc: Document,
  shadow: ShadowRoot,
  popovers: PopoverGroup,
  tab: TabName,
  on: { search(typed: string): void; filter(pick: ActiveFilter): void }
): PaneHead {
  const make = maker(doc);
  const node = make("div", "panehead");
  node.setAttribute("data-lahe-pane-head", tab);
  const input = doc.createElement("input");
  input.className = "search";
  input.setAttribute("type", "search");
  input.setAttribute("placeholder", SEARCH_PLACEHOLDER);
  input.setAttribute("aria-label", SEARCH_LABEL);
  input.setAttribute("data-lahe-search", tab);
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");
  input.addEventListener("input", () => {
    on.search(input.value);
  });
  node.appendChild(input);

  const wrap = make("div", "filterwrap");
  const toggle = make("button", "filterbtn");
  toggle.setAttribute("type", "button");
  toggle.setAttribute("aria-haspopup", "true");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "Filter: show all, comments, or edits");
  toggle.title = "Show all, only comments, or only hand edits";
  toggle.setAttribute("data-lahe-filter-toggle", tab);
  toggle.innerHTML = FILTER_ICON;
  const label = make("span", "filterbtn__label", "");
  toggle.appendChild(label);
  wrap.appendChild(toggle);

  const choices = make("div", "filter");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Show");
  choices.setAttribute("data-lahe-filter-bar", tab);
  choices.hidden = true;

  const popover = popovers.add({
    doc,
    shadow,
    owner: wrap,
    button: toggle,
    show: () => {
      choices.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
    },
    hide: (by) => {
      choices.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      if (by === "button" || by === "escape") toggle.focus();
    }
  });

  const options = [FILTER.ALL, FILTER.COMMENTS, FILTER.EDITS].map((pick) => {
    const option = make("button", "filter__opt", FILTER_LABEL[pick]);
    option.setAttribute("type", "button");
    option.setAttribute("data-lahe-filter-option", pick);
    option.addEventListener("click", () => {
      on.filter(pick);
      popover.close("button");
    });
    choices.appendChild(option);
    return { pick, option };
  });
  wrap.appendChild(choices);
  node.appendChild(wrap);

  toggle.addEventListener("click", () => {
    if (popover.isOpen()) popover.close("button");
    else if (popover.open()) options.find((each) => each.option.getAttribute("aria-pressed") === "true")?.option.focus();
  });

  const filterEmpty = make("div", "filterempty", "");
  filterEmpty.setAttribute("data-lahe-filter-empty", tab);
  const searchEmpty = make("div", "searchempty", "");
  searchEmpty.setAttribute("data-lahe-search-empty", tab);
  searchEmpty.hidden = true;

  return {
    node,
    notes: [filterEmpty, searchEmpty],
    drawFilter: (filter) => {
      for (const each of options) setAttribute(each.option, "aria-pressed", each.pick === filter ? "true" : "false");
      const filtering = filter !== FILTER.ALL;
      setAttribute(toggle, "data-lahe-filtering", filtering ? "true" : "false");
      setText(label, filtering ? FILTER_LABEL[filter] : "");
      setText(filterEmpty, filter === FILTER.ALL ? "" : FILTER_EMPTY[filter]);
    },
    drawSearch: (typed, says) => {
      if (input.value !== typed) input.value = typed;
      setText(searchEmpty, says);
      setHidden(searchEmpty, !says);
    },
    isFilterOpen: () => popover.isOpen()
  };
}
