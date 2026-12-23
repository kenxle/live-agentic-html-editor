/*
 * read-when: Changing the tabs, their counts or their badges.
 */

import type { CardTally } from "./card-facts.ts";
import { maker, setAttribute, setHidden, setText } from "./elements.ts";
import { TAB, TABS } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";

export type FreshCounts = Readonly<Record<TabName, number>>;
export interface TabStrip {
  readonly node: HTMLElement;
  draw(current: TabName, tally: CardTally, fresh: FreshCounts): void;
}

const LABEL: Readonly<Record<TabName, string>> = { [TAB.ACTIVE]: "Active", [TAB.DONE]: "Done" };

export function createTabStrip(doc: Document, select: (tab: TabName) => void): TabStrip {
  const make = maker(doc);
  const node = make("div", "tabs");
  node.setAttribute("role", "tablist");
  const tabs = TABS.map((name) => {
    const button = make("button", "tab");
    button.setAttribute("role", "tab");
    button.setAttribute("data-tab", name);
    const count = make("span", "count", "0");
    const badge = make("span", "newmark");
    badge.setAttribute("data-tab-new", name);
    badge.hidden = true;
    button.append(make("span", undefined, LABEL[name]), count, badge);
    button.addEventListener("click", () => {
      select(name);
    });
    node.appendChild(button);
    return { name, button, count, badge };
  });

  return {
    node,
    draw: (current, tally, fresh) => {
      for (const { name, button, count, badge } of tabs) {
        setAttribute(button, "aria-selected", String(name === current));
        setText(count, String(tally[name]));
        setText(badge, fresh[name] ? String(fresh[name]) : "");
        setHidden(badge, fresh[name] === 0);
      }
    }
  };
}
