/*
 * read-when: The block-type menu's keys or rows are wrong.
 */

import { BLOCK_TYPES, GESTURE, chordLabelFor, gestureFor } from "../../../domain/gestures.ts";
import type { BlockTag, Platform } from "../../../domain/gestures.ts";
import { BAR_CLASS } from "./edit-styles.ts";

export interface TypeMenu {
  readonly button: HTMLButtonElement;
  readonly list: HTMLElement;
  readonly rows: readonly HTMLButtonElement[];
  allow: (label: string, current: string | null, allowed: ReadonlySet<BlockTag>) => void;
  isOpen: () => boolean;
  open: (row: number) => boolean;
  close: () => boolean;
}

const MENU_UP = "lahe-edit-bar__menu--up";
const MARGIN_BELOW = 8;

export function createTypeMenu(options: {
  readonly document: Document;
  readonly platform: Platform;
  readonly pick: (tag: BlockTag) => void;
  readonly backToText: () => void;
  readonly keepCaret: () => void;
}): TypeMenu {
  const { document: page, platform, pick, backToText, keepCaret } = options;
  let opened = false;

  const button = page.createElement("button");
  button.type = "button";
  button.className = "lahe-edit-bar__btn lahe-edit-bar__type";
  button.setAttribute("data-lahe-command", "block-type");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.textContent = "Paragraph";
  const list = page.createElement("div");
  list.className = "lahe-edit-bar__menu";
  list.setAttribute("role", "menu");
  list.setAttribute("aria-label", "Block type");
  list.hidden = true;

  const close = (): boolean => {
    if (!opened) return false;
    opened = false;
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
    return true;
  };

  const rows = BLOCK_TYPES.map((type) => {
    const row = page.createElement("button");
    row.type = "button";
    row.className = "lahe-edit-bar__row";
    row.setAttribute("role", "menuitem");
    row.setAttribute("data-lahe-type", type.tag);
    row.tabIndex = -1;
    const cell = (name: string, words: string): void => {
      const span = page.createElement("span");
      span.className = name;
      span.textContent = words;
      row.append(span);
    };
    cell("lahe-edit-bar__rowname", type.label);
    cell("lahe-edit-bar__rowkey", chordLabelFor(type.tag, platform) ?? "");
    cell("lahe-edit-bar__rowmd", type.shortcuts[0]?.trim() ?? "");
    row.addEventListener("click", () => {
      if (row.getAttribute("aria-disabled") === "true") return;
      close();
      backToText();
      pick(type.tag);
    });
    list.append(row);
    return row;
  });

  const focusRow = (at: number): void => {
    rows[((at % rows.length) + rows.length) % rows.length]?.focus();
  };

  const open = (row: number): boolean => {
    if (opened || button.disabled) return false;
    keepCaret();
    opened = true;
    list.hidden = false;
    button.setAttribute("aria-expanded", "true");
    list.classList.remove(MENU_UP);
    const bar = button.closest("." + BAR_CLASS);
    const below = (bar ?? button).getBoundingClientRect().bottom + list.getBoundingClientRect().height + MARGIN_BELOW;
    if (below > (page.defaultView?.innerHeight ?? Infinity)) list.classList.add(MENU_UP);
    focusRow(row);
    return true;
  };

  button.addEventListener("click", () => {
    if (!opened) open(0);
    else if (close()) backToText();
  });
  button.addEventListener("keydown", (event) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      open(event.key === "ArrowUp" ? rows.length - 1 : 0);
    } else if (event.key === "Escape" || (event.key === "Tab" && event.shiftKey)) {
      event.preventDefault();
      backToText();
    }
  });

  list.addEventListener("keydown", (event) => {
    const root = list.getRootNode();
    const at = rows.findIndex((row) => "activeElement" in root && root.activeElement === row);
    const got = gestureFor({ type: "keydown", key: event.key, blockMenuOpen: true, editing: true });
    if (got.gesture === GESTURE.CLOSE_MENU) {
      event.preventDefault();
      event.stopPropagation();
      close();
      backToText();
      return;
    }
    const to = new Map([
      ["ArrowDown", at + 1],
      ["ArrowUp", at - 1],
      ["Home", 0],
      ["End", rows.length - 1]
    ]).get(event.key);
    if (to !== undefined) {
      event.preventDefault();
      focusRow(to);
    } else if (event.key === "Tab") close();
  });

  return {
    button,
    list,
    rows,
    allow: (label, current, allowed) => {
      button.textContent = label;
      button.disabled = allowed.size === 0;
      button.setAttribute("aria-disabled", button.disabled ? "true" : "false");
      BLOCK_TYPES.forEach((type, at) => {
        rows[at]?.setAttribute("aria-disabled", allowed.has(type.tag) ? "false" : "true");
        rows[at]?.setAttribute("aria-checked", type.tag === current ? "true" : "false");
      });
    },
    isOpen: () => opened,
    open,
    close
  };
}
