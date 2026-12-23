/*
 * read-when: Adding a menu item, or the menu and its groups misbehave.
 */

import { maker } from "./elements.ts";
import { PRESENT } from "./head-words.ts";
import type { PopoverGroup } from "./popover.ts";

export const FOLD_ALL: { readonly COLLAPSE: "collapse-cards"; readonly EXPAND: "expand-cards" } = {
  COLLAPSE: "collapse-cards",
  EXPAND: "expand-cards"
};

export type MenuChoice = "copy" | "export" | "collapse-cards" | "expand-cards" | "present" | "shortcuts";
export interface HeadMenu {
  readonly node: HTMLElement;
  open(from?: "first" | "last"): void;
  close(): void;
  isOpen(): boolean;
}

type Entry =
  | { readonly label: string; readonly choice: MenuChoice }
  | { readonly label: string; readonly group: string; readonly entries: readonly { readonly label: string; readonly choice: MenuChoice }[] };

const ENTRIES: readonly Entry[] = [
  {
    label: "Export review",
    group: "export-review",
    entries: [
      { label: "Copy review to clipboard", choice: "copy" },
      { label: "Export review to file", choice: "export" }
    ]
  },
  {
    label: "View",
    group: "view",
    entries: [
      { label: "Collapse all threads", choice: FOLD_ALL.COLLAPSE },
      { label: "Expand all threads", choice: FOLD_ALL.EXPAND },
      { label: PRESENT.MENU_LABEL, choice: PRESENT.ACTION }
    ]
  },
  { label: "Keyboard shortcuts", choice: "shortcuts" }
];

const LABEL = "More actions";
const LEAVE_GRACE_MS = 300;

interface Group {
  readonly name: string;
  readonly item: HTMLButtonElement;
  readonly sub: HTMLElement;
  readonly items: HTMLButtonElement[];
}

export function createHeadMenu(
  doc: Document,
  shadow: ShadowRoot,
  popovers: PopoverGroup,
  choose: (choice: MenuChoice) => void
): HeadMenu {
  const make = maker(doc);
  const node = make("div", "menuwrap");
  const button = make("button", "iconbtn", "⋯");
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", LABEL);
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.title = LABEL;
  const list = make("div", "menu");
  list.setAttribute("role", "menu");
  list.setAttribute("aria-label", LABEL);
  list.hidden = true;
  const groups: Group[] = [];
  const all: HTMLButtonElement[] = [];

  function item(label: string, action: string): HTMLButtonElement {
    const entry = doc.createElement("button");
    entry.className = "menuitem";
    entry.textContent = label;
    entry.setAttribute("type", "button");
    entry.setAttribute("role", "menuitem");
    entry.setAttribute("data-action", action);
    entry.tabIndex = -1;
    all.push(entry);
    return entry;
  }

  function setGroup(group: Group, open: boolean): void {
    group.item.setAttribute("aria-expanded", open ? "true" : "false");
    for (const child of group.items) child.hidden = !open;
    const view = doc.defaultView;
    if (!open || !view) return;
    const rect = group.item.getBoundingClientRect();
    group.sub.style.top = String(Math.max(8, rect.top - 6)) + "px";
    group.sub.style.right = String(Math.max(8, view.innerWidth - rect.left + 2)) + "px";
  }

  function visible(): HTMLButtonElement[] {
    return all.filter((entry) => !entry.hidden);
  }

  function focusAt(index: number): void {
    const items = visible();
    items[((index % items.length) + items.length) % items.length]?.focus();
  }

  const popover = popovers.add({
    doc,
    shadow,
    owner: node,
    button,
    closesOnTab: true,
    show: () => {
      list.hidden = false;
      button.setAttribute("aria-expanded", "true");
    },
    hide: (by) => {
      list.hidden = true;
      button.setAttribute("aria-expanded", "false");
      for (const group of groups) setGroup(group, false);
      if (by === "button" || by === "escape") button.focus();
    }
  });

  function choice(label: string, action: MenuChoice): HTMLButtonElement {
    const entry = item(label, action);
    entry.addEventListener("click", () => {
      popover.close("button");
      choose(action);
    });
    return entry;
  }

  function buildGroup(label: string, name: string, entries: readonly { readonly label: string; readonly choice: MenuChoice }[]): void {
    const wrap = make("div", "menugroup");
    const opener = item(label, name);
    opener.className = "menuitem menuitem--group";
    opener.setAttribute("aria-expanded", "false");
    opener.setAttribute("aria-haspopup", "menu");
    const sub = make("div", "menu submenu");
    sub.setAttribute("role", "menu");
    sub.setAttribute("aria-label", label);
    const group: Group = { name, item: opener, sub, items: [] };
    groups.push(group);
    wrap.appendChild(opener);
    wrap.appendChild(sub);
    for (const entry of entries) {
      const child = choice(entry.label, entry.choice);
      child.setAttribute("data-parent", name);
      child.hidden = true;
      group.items.push(child);
      sub.appendChild(child);
    }

    let leaving: number | undefined;
    const stay = (): void => {
      doc.defaultView?.clearTimeout(leaving);
    };
    opener.addEventListener("click", () => {
      setGroup(group, true);
    });
    wrap.addEventListener("mouseenter", () => {
      stay();
      for (const other of groups) if (other !== group) setGroup(other, false);
      setGroup(group, true);
    });
    wrap.addEventListener("mouseleave", () => {
      stay();
      leaving = doc.defaultView?.setTimeout(() => {
        if (!wrap.matches(":hover")) setGroup(group, false);
      }, LEAVE_GRACE_MS);
    });
    list.appendChild(wrap);
  }

  for (const entry of ENTRIES) {
    if ("group" in entry) buildGroup(entry.label, entry.group, entry.entries);
    else list.appendChild(choice(entry.label, entry.choice));
  }

  function open(from: "first" | "last" = "first"): void {
    if (popover.open()) focusAt(from === "last" ? -1 : 0);
  }

  function intoGroup(event: KeyboardEvent, focused: HTMLElement): void {
    const name = focused.getAttribute("aria-expanded") === null ? focused.getAttribute("data-parent") : focused.getAttribute("data-action");
    const group = groups.find((each) => each.name === name);
    if (!group) return;
    event.preventDefault();
    const into = event.key === "ArrowRight";
    setGroup(group, into);
    focusAt(visible().indexOf(group.item) + (into ? 1 : 0));
  }

  button.addEventListener("click", () => {
    if (popover.isOpen()) popover.close("button");
    else open();
  });
  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open(event.key === "ArrowUp" ? "last" : "first");
  });
  list.addEventListener("keydown", (event) => {
    const items = visible();
    const index = items.findIndex((entry) => entry === shadow.activeElement);
    const to: Readonly<Record<string, number>> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 };
    const next = to[event.key];
    if (next !== undefined) {
      event.preventDefault();
      focusAt(next);
      return;
    }
    const focused = items[index];
    if (focused && (event.key === "ArrowRight" || event.key === "ArrowLeft")) intoGroup(event, focused);
  });

  node.appendChild(button);
  node.appendChild(list);

  return {
    node,
    open,
    close: () => {
      popover.close("other");
    },
    isOpen: () => popover.isOpen()
  };
}
