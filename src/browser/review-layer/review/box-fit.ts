/*
 * read-when: The comment box has the wrong height for its text.
 */

import { markChrome } from "../../../contract/markers.ts";
import { BOX_WIDTH, sizeFor } from "./box-size.ts";
import type { BoxSize, Corner } from "./box-size.ts";
import { MIRROR_CLASS } from "./box-styles.ts";

export interface BoxFit {
  readonly mirror: HTMLElement;
  fit: (options: { readonly mayShrink: boolean; readonly corner: Corner | null }) => BoxSize | null;
}

const LINE_HEIGHT_DEFAULT = 20;

export function createBoxFit(options: {
  readonly box: HTMLElement;
  readonly field: HTMLTextAreaElement;
  readonly moves: boolean;
  readonly window: Window;
}): BoxFit {
  const { box, field } = options;
  const view = options.window;
  const mirror = box.ownerDocument.createElement("div");
  mirror.className = MIRROR_CLASS;
  mirror.setAttribute("aria-hidden", "true");
  markChrome(mirror);

  let lineHeight: number | null = null;
  let restHeight: number | null = null;
  let heldLines = 1;
  let heldHeight = 0;
  let lastLength: number | null = null;

  const copyStyle = (): number => {
    const from = view.getComputedStyle(field);
    const style = mirror.style;
    style.boxSizing = from.boxSizing;
    style.font = from.font;
    style.fontFamily = from.fontFamily;
    style.fontSize = from.fontSize;
    style.fontWeight = from.fontWeight;
    style.lineHeight = from.lineHeight;
    style.letterSpacing = from.letterSpacing;
    style.padding = from.padding;
    style.borderStyle = "solid";
    style.borderWidth = from.borderWidth;
    style.minHeight = from.minHeight;
    const parsed = parseFloat(from.lineHeight);
    return parsed > 0 ? parsed : LINE_HEIGHT_DEFAULT;
  };

  const heightOf = (words: string): number => {
    mirror.textContent = words + "\n";
    return mirror.scrollHeight;
  };

  return {
    mirror,
    fit: ({ mayShrink, corner }) => {
      if (!box.isConnected) return null;
      const outer = box.getBoundingClientRect();
      const inner = field.getBoundingClientRect();
      lineHeight ??= copyStyle();
      const width = String(Math.max(1, BOX_WIDTH - Math.max(0, outer.width - inner.width))) + "px";
      if (mirror.style.width !== width) mirror.style.width = width;
      restHeight ??= heightOf("");

      const words = field.value;
      const deleted = lastLength !== null && words.length < lastLength;
      lastLength = words.length;

      const size = sizeFor({
        contentHeight: heightOf(words),
        restHeight,
        lineHeight,
        chromeHeight: Math.max(0, outer.height - inner.height),
        heldLines,
        heldHeight,
        mayShrink: mayShrink || deleted,
        corner: corner ?? { top: outer.top, left: outer.left },
        viewport: { width: view.innerWidth, height: view.innerHeight }
      });
      heldLines = size.lines;
      heldHeight = size.inputHeight;

      field.style.height = String(size.inputHeight) + "px";
      field.style.overflowY = size.capped ? "auto" : "hidden";
      if (options.moves) {
        box.style.width = String(size.width) + "px";
        box.style.top = String(Math.round(size.top)) + "px";
        box.style.left = String(Math.round(size.left)) + "px";
      }
      return size;
    }
  };
}
