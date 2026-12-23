/*
 * read-when: The placeholder or the screen reader line is wrong.
 */

import { markChrome } from "../../../contract/markers.ts";
import type { PixelRect } from "./edit-bar.ts";
import { PLACEHOLDER } from "./edit-words.ts";

export interface WritingAids {
  placeholderOn: (unit: Element | null) => void;
  say: (words: string) => void;
  forget: () => void;
  placeholder: () => { readonly text: string; readonly rect: PixelRect } | null;
  said: () => readonly string[];
}

const SAID_KEPT = 50;

export function createWritingAids(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
}): WritingAids {
  const { document: page, window: view, surface } = options;
  const announced: string[] = [];
  let live: HTMLDivElement | null = null;
  let empty: HTMLDivElement | null = null;

  const drawn = (kept: HTMLDivElement | null, className: string, fill: (node: HTMLDivElement) => void): HTMLDivElement | null => {
    const root = surface();
    if (kept || !root) return kept;
    const made = page.createElement("div");
    made.className = className;
    markChrome(made);
    fill(made);
    root.append(made);
    return made;
  };
  const hidePlaceholder = (): void => {
    if (empty) empty.style.display = "none";
  };

  return {
    placeholderOn: (unit) => {
      if (!unit) {
        hidePlaceholder();
        return;
      }
      empty = drawn(empty, "lahe-edit-placeholder", (node) => {
        node.setAttribute("aria-hidden", "true");
        node.textContent = PLACEHOLDER;
      });
      if (!empty) return;
      const box = unit.getBoundingClientRect();
      const type = view.getComputedStyle(unit);
      Object.assign(empty.style, {
        top: String(box.top) + "px",
        left: String(box.left + (parseFloat(type.paddingLeft) || 0)) + "px",
        height: String(box.height) + "px",
        fontSize: type.fontSize,
        lineHeight: type.lineHeight,
        fontFamily: type.fontFamily,
        display: "block"
      });
    },
    say: (words) => {
      announced.push(words);
      if (announced.length > SAID_KEPT) announced.shift();
      live = drawn(live, "lahe-edit-live", (node) => {
        node.setAttribute("role", "status");
        node.setAttribute("aria-live", "polite");
      });
      if (!live) return;
      live.textContent = "";
      live.textContent = words;
    },
    forget: () => {
      live?.remove();
      empty?.remove();
      live = null;
      empty = null;
    },
    placeholder: () => {
      if (!empty || empty.style.display === "none") return null;
      const { x, y, width, height } = empty.getBoundingClientRect();
      return { text: empty.textContent, rect: { x, y, width, height } };
    },
    said: () => announced.slice()
  };
}
