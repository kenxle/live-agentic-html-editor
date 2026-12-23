/*
 * read-when: Adding a control to the edit bar.
 */

import { markChrome } from "../../../contract/markers.ts";
import { FORMAT_COMMANDS } from "../../../domain/gestures.ts";
import type { BlockTag, FormatCommand, Platform } from "../../../domain/gestures.ts";
import type { TypeState } from "./block-types.ts";
import { BAR_CLASS } from "./edit-styles.ts";
import { DELETE_BLOCK_LABEL, DELETE_ITEM_LABEL, HINT_EDIT_STATE, HINT_FINISH, LABEL_EDITING } from "./edit-words.ts";
import { createTypeMenu } from "./type-menu.ts";

export interface BarState {
  readonly mode: "run" | "legacy" | "no block";
  readonly type: TypeState | null;
  readonly remove: "block" | "item" | "off";
  readonly notice: string | null;
}
export interface BarActions {
  readonly format: (command: FormatCommand) => void;
  readonly setType: (tag: BlockTag) => void;
  readonly remove: () => void;
  readonly backToText: () => void;
  readonly keepCaret: () => void;
}
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cx?: number;
  readonly cy?: number;
}
export interface BarReport {
  readonly rect: PixelRect;
  readonly label: string;
  readonly hint: string | null;
  readonly notice: boolean;
  readonly typeVisible: boolean;
  readonly typeLabel: string;
  readonly typeDisabled: boolean;
  readonly formatVisible: boolean;
  readonly deleteVisible: boolean;
  readonly menuOpen: boolean;
  readonly menuUp: boolean;
  readonly menuRect: PixelRect | null;
  readonly typeRect: PixelRect;
  readonly focused: string | null;
  readonly rows: readonly {
    readonly tag: string;
    readonly label: string;
    readonly chord: string;
    readonly markdown: string;
    readonly disabled: boolean;
    readonly rect: PixelRect | null;
  }[];
}
export interface EditBar {
  readonly node: HTMLElement;
  show: (state: BarState) => void;
  hide: () => void;
  fit: (room: number) => void;
  focusFirst: () => boolean;
  isMenuOpen: () => boolean;
  closeMenu: (returnFocus: boolean) => boolean;
  holds: (x: number, y: number) => boolean;
  buttonNode: (name: string) => Element | null;
  report: () => BarReport | null;
}

const BUTTON_CLASS = "lahe-edit-bar__btn";

function plainRect(element: Element): PixelRect {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height, cx: x + width / 2, cy: y + height / 2 };
}

function shown(element: HTMLElement, isShown: boolean): void {
  element.style.display = isShown ? "" : "none";
}

function contains(element: Element, x: number, y: number): boolean {
  const box = element.getBoundingClientRect();
  return (box.width > 0 || box.height > 0) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

export function createEditBar(options: {
  readonly document: Document;
  readonly platform: Platform;
  readonly actions: BarActions;
}): EditBar {
  const { document: page, platform, actions } = options;
  let fitted: string | null = null;

  const node = page.createElement("div");
  node.className = BAR_CLASS;
  markChrome(node);
  const span = (className: string, words = ""): HTMLSpanElement => {
    const made = page.createElement("span");
    made.className = className;
    made.textContent = words;
    return made;
  };
  const button = (command: string, words: string, press: () => void): HTMLButtonElement => {
    const made = page.createElement("button");
    made.type = "button";
    made.className = BUTTON_CLASS;
    made.setAttribute("data-lahe-command", command);
    made.textContent = words;
    made.addEventListener("click", press);
    return made;
  };

  const label = span("lahe-edit-bar__label", LABEL_EDITING);
  const firstSep = span("lahe-edit-bar__sep");
  const menu = createTypeMenu({
    document: page,
    platform,
    pick: actions.setType,
    backToText: actions.backToText,
    keepCaret: actions.keepCaret
  });
  const typeWrap = span("lahe-edit-bar__typewrap");
  typeWrap.append(menu.button, menu.list);
  const typeSep = span("lahe-edit-bar__sep");
  const formats = FORMAT_COMMANDS.map((command) => {
    const made = button(command, command === "bold" ? "B" : "I", () => {
      actions.format(command);
    });
    made.setAttribute("aria-label", command === "bold" ? "Bold" : "Italic");
    return made;
  });
  const remove = button("delete", DELETE_BLOCK_LABEL, actions.remove);
  const lastSep = span("lahe-edit-bar__sep");
  const hint = span("lahe-edit-bar__hint", HINT_FINISH);
  node.append(label, firstSep, typeWrap, typeSep, ...formats, remove, lastSep, hint);
  node.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  const firstControl = (): HTMLButtonElement | null =>
    [...node.querySelectorAll<HTMLButtonElement>("." + BUTTON_CLASS)].find((each) => !each.disabled && each.offsetParent !== null) ?? null;
  node.addEventListener("keydown", (event) => {
    const isBackOut = event.key === "Tab" && event.shiftKey && event.target === firstControl();
    if (event.key !== "Escape" && !isBackOut) return;
    event.preventDefault();
    menu.close();
    actions.backToText();
  });

  const isShowing = (): boolean => node.style.display !== "none";

  return {
    node,
    show: (state) => {
      const isRun = state.mode === "run";
      const hasBlock = state.mode !== "no block";
      node.style.display = "flex";
      node.setAttribute("data-lahe-edit-state", hasBlock ? "block" : "none");
      shown(typeWrap, isRun);
      shown(typeSep, isRun);
      for (const each of [...formats, remove, firstSep]) shown(each, hasBlock);
      if (state.type) menu.allow(state.type.label, state.type.tag, state.type.allowed);
      remove.disabled = state.remove === "off";
      const removeWords = state.remove === "item" ? DELETE_ITEM_LABEL : DELETE_BLOCK_LABEL;
      if (remove.textContent !== removeWords) remove.textContent = removeWords;
      const words = state.notice ?? (hasBlock ? HINT_FINISH : HINT_EDIT_STATE);
      if (hint.textContent !== words) hint.textContent = words;
      hint.setAttribute("data-lahe-notice", state.notice === null ? "false" : "true");
      hint.setAttribute("role", state.notice === null ? "presentation" : "status");
    },
    hide: () => {
      node.style.display = "none";
      fitted = null;
    },
    fit: (room) => {
      const key = [room, hint.textContent, hint.getAttribute("data-lahe-notice"), node.getAttribute("data-lahe-edit-state"), typeWrap.style.display, menu.button.textContent, remove.textContent].join("|");
      if (key === fitted || !node.isConnected || !isShowing()) return;
      fitted = key;
      shown(hint, true);
      shown(lastSep, true);
      if (node.getBoundingClientRect().width > room && hint.getAttribute("data-lahe-notice") !== "true") {
        shown(hint, false);
        shown(lastSep, false);
      }
    },
    focusFirst: () => {
      const first = firstControl();
      if (!first) return false;
      actions.keepCaret();
      first.focus();
      return true;
    },
    isMenuOpen: menu.isOpen,
    closeMenu: (returnFocus) => {
      const closed = menu.close();
      if (closed && returnFocus) actions.backToText();
      return closed;
    },
    holds: (x, y) => (menu.isOpen() && contains(menu.list, x, y)) || (isShowing() && contains(node, x, y)),
    buttonNode: (name) => node.querySelector('[data-lahe-command="' + name + '"]'),
    report: () => {
      if (!node.isConnected || !isShowing()) return null;
      const root = node.getRootNode();
      const active = "activeElement" in root ? root.activeElement : null;
      const focusedRow = menu.rows.find((row) => row === active);
      return {
        rect: plainRect(node),
        label: label.textContent,
        hint: hint.style.display === "none" ? null : hint.textContent,
        notice: hint.getAttribute("data-lahe-notice") === "true",
        typeVisible: typeWrap.style.display !== "none",
        typeLabel: menu.button.textContent,
        typeDisabled: menu.button.disabled,
        formatVisible: formats[0]?.style.display !== "none",
        deleteVisible: remove.style.display !== "none",
        menuOpen: menu.isOpen(),
        menuUp: menu.list.classList.contains("lahe-edit-bar__menu--up"),
        menuRect: menu.isOpen() ? plainRect(menu.list) : null,
        typeRect: plainRect(menu.button),
        focused: active === menu.button ? "type" : focusedRow ? "row:" + (focusedRow.getAttribute("data-lahe-type") ?? "") : null,
        rows: menu.rows.map((row) => {
          const cell = (name: string): string => row.querySelector(name)?.textContent ?? "";
          return {
            tag: row.getAttribute("data-lahe-type") ?? "",
            label: cell(".lahe-edit-bar__rowname"),
            chord: cell(".lahe-edit-bar__rowkey"),
            markdown: cell(".lahe-edit-bar__rowmd"),
            disabled: row.getAttribute("aria-disabled") === "true",
            rect: menu.isOpen() ? plainRect(row) : null
          };
        })
      };
    }
  };
}
