/*
 * read-when: Pick mode outlines or takes the wrong element.
 */

import { isInsideOverlay, markChrome } from "../../../contract/markers.ts";
import { OUTLINE_CLASS } from "./box-styles.ts";
import { elementForPick } from "./comment-target.ts";

export interface PickState {
  readonly active: boolean;
  readonly outlining: string | null;
  readonly element: Element | null;
}
export interface ElementPick {
  start: () => PickState;
  stop: () => PickState;
  state: () => PickState;
  isActive: () => boolean;
  over: (target: EventTarget | null) => void;
  take: (target: EventTarget | null) => Element | null;
  forget: () => void;
}

export function createElementPick(options: {
  readonly document: Document | null;
  readonly surface: () => ShadowRoot | null;
}): ElementPick {
  const page = options.document;
  let active = false;
  let element: Element | null = null;
  let outline: HTMLElement | null = null;
  let drawn = "";

  const made = (): HTMLElement | null => {
    if (outline?.parentNode) return outline;
    const surface = options.surface();
    if (!page || !surface) return null;
    outline = page.createElement("div");
    outline.className = OUTLINE_CLASS;
    markChrome(outline);
    surface.append(outline);
    drawn = "";
    return outline;
  };

  const show = (over: Element | null): void => {
    const node = made();
    if (!node) return;
    if (!over) {
      node.style.display = "none";
      drawn = "";
      return;
    }
    const rect = over.getBoundingClientRect();
    const place = [rect.top, rect.left, rect.width, rect.height].join(" ");
    if (place === drawn) return;
    drawn = place;
    node.style.display = "block";
    node.style.top = String(rect.top) + "px";
    node.style.left = String(rect.left) + "px";
    node.style.width = String(rect.width) + "px";
    node.style.height = String(rect.height) + "px";
  };

  const state = (): PickState => ({
    active,
    outlining: element ? element.id || element.tagName : null,
    element
  });

  const turn = (on: boolean): PickState => {
    active = on;
    element = null;
    show(null);
    return state();
  };

  return {
    start: () => turn(true),
    stop: () => turn(false),
    state,
    isActive: () => active,
    over: (target) => {
      if (!active || !page) return;
      const over = elementForPick(target);
      if (!over || isInsideOverlay(over)) return;
      element = over === page.documentElement || over === page.body ? null : over;
      show(element);
    },
    take: (target) => {
      const taken = element?.isConnected ? element : elementForPick(target);
      turn(false);
      return taken;
    },
    forget: () => {
      outline = null;
    }
  };
}
