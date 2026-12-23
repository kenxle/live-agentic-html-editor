/*
 * read-when: "+ Write here" stays, flickers or does not show.
 */

import { isInsideOverlay, markChrome } from "../../../contract/markers.ts";
import { normalizeText } from "../../../domain/text.ts";
import { LINE_HALF } from "./bar-place.ts";
import type { PixelRect } from "./edit-bar.ts";
import { railRoom } from "./edit-frame.ts";
import { INSERT_LINE_LABEL } from "./edit-words.ts";
import { gapAt } from "./gap-finder.ts";

export interface WriteHereLine {
  pointerMoved: (event: MouseEvent) => void;
  pointerAway: () => void;
  holds: (x: number, y: number) => boolean;
  remove: () => void;
  report: () => {
    readonly rect: PixelRect;
    readonly label: string;
    readonly opacity: string;
    readonly transition: string;
    readonly after: string | null;
  } | null;
}

const SHOWN = "data-lahe-show";
const EDGE = 8;
const SHORTEST = 40;
const AFTER_WORDS = 80;

export function createWriteHereLine(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
  readonly isWanted: () => boolean;
  readonly keepClearOf: () => { readonly frame: PixelRect | null; readonly bar: PixelRect | null };
  readonly write: (after: Element) => void;
}): WriteHereLine {
  const { document: page, window: view, surface, isWanted, keepClearOf, write } = options;
  let node: HTMLDivElement | null = null;
  let target: Element | null = null;
  let drawnAt: { readonly bottom: number; readonly left: number } | null = null;
  let pointer: { readonly x: number; readonly y: number } | null = null;
  let placing: number | null = null;
  let watching: number | null = null;

  const isShown = (): boolean => node?.getAttribute(SHOWN) === "true";

  const holds = (x: number, y: number): boolean => {
    if (!node || !target || !isShown()) return false;
    const box = node.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  };

  const stopWatch = (): void => {
    if (watching !== null) view.cancelAnimationFrame(watching);
    watching = null;
  };

  const hide = (): void => {
    target = null;
    drawnAt = null;
    stopWatch();
    node?.removeAttribute(SHOWN);
  };

  const remove = (): void => {
    hide();
    pointer = null;
    if (placing !== null) view.cancelAnimationFrame(placing);
    placing = null;
    node?.remove();
    node = null;
  };

  const make = (): HTMLDivElement => {
    const made = page.createElement("div");
    made.className = "lahe-insert-line";
    made.setAttribute("role", "button");
    made.setAttribute("aria-label", INSERT_LINE_LABEL);
    markChrome(made);
    const rule = page.createElement("span");
    rule.className = "lahe-insert-line__rule";
    const label = page.createElement("span");
    label.className = "lahe-insert-line__label";
    label.textContent = INSERT_LINE_LABEL;
    made.append(rule, label);
    made.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    made.addEventListener("click", (event) => {
      event.preventDefault();
      if (target) write(target);
    });
    return made;
  };

  const drawn = (): HTMLDivElement | null => {
    const root = surface();
    if (!root) return null;
    if (!node?.isConnected) {
      node = make();
      root.append(node);
    }
    return node;
  };

  const isInPlace = (): boolean => {
    if (!target?.isConnected || !drawnAt) return false;
    const box = target.getBoundingClientRect();
    return Math.abs(box.bottom - drawnAt.bottom) <= 1 && Math.abs(box.left - drawnAt.left) <= 1;
  };

  const watch = (): void => {
    if (watching !== null) return;
    const tick = (): void => {
      watching = null;
      if (!isWanted()) {
        remove();
        return;
      }
      if (!target) return;
      if (!isInPlace()) place();
      watch();
    };
    watching = view.requestAnimationFrame(tick);
  };

  function place(): void {
    if (!isWanted()) {
      remove();
      return;
    }
    if (!pointer) {
      hide();
      return;
    }
    if (holds(pointer.x, pointer.y) && isInPlace()) return;
    const gap = gapAt(page, pointer.x, pointer.y, { strict: false });
    const line = gap ? drawn() : null;
    if (!gap || !line) {
      hide();
      return;
    }
    const right = Math.min(gap.right, view.innerWidth - railRoom(surface, view) - EDGE);
    const { frame, bar } = keepClearOf();
    const isOnFrame = frame !== null && gap.y - LINE_HALF < frame.y + frame.height && gap.y > frame.y;
    const y = isOnFrame ? frame.y + frame.height + LINE_HALF : gap.y;
    const isOnBar =
      bar !== null && bar.width > 0 && bar.y < y + LINE_HALF && bar.y + bar.height > y - LINE_HALF && bar.x + bar.width + EDGE < right - SHORTEST;
    const left = isOnBar ? Math.max(gap.left, bar.x + bar.width + EDGE) : gap.left;
    target = gap.block;
    line.style.top = String(Math.round(y - LINE_HALF)) + "px";
    line.style.left = String(Math.round(left)) + "px";
    line.style.width = String(Math.max(SHORTEST, Math.round(right - left))) + "px";
    const { bottom, left: blockLeft } = gap.block.getBoundingClientRect();
    drawnAt = { bottom, left: blockLeft };
    line.setAttribute(SHOWN, "true");
    watch();
  }

  return {
    pointerMoved: (event) => {
      if (!isWanted()) {
        if (node) remove();
        return;
      }
      if (isInsideOverlay(event.target instanceof Node ? event.target : null)) {
        if (!holds(event.clientX, event.clientY)) hide();
        return;
      }
      pointer = { x: event.clientX, y: event.clientY };
      placing ??= view.requestAnimationFrame(() => {
        placing = null;
        place();
      });
    },
    pointerAway: () => {
      if (!node) return;
      if (isWanted()) hide();
      else remove();
    },
    holds,
    remove,
    report: () => {
      if (!node || !isShown()) return null;
      const { x, y, width, height } = node.getBoundingClientRect();
      const style = view.getComputedStyle(node);
      return {
        rect: { x, y, width, height, cx: x + width / 2, cy: y + height / 2 },
        label: node.textContent,
        opacity: style.opacity,
        transition: style.transitionDuration,
        after: target ? normalizeText(target.textContent).slice(0, AFTER_WORDS) : null
      };
    }
  };
}
