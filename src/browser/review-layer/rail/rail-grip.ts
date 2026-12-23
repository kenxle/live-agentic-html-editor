/*
 * read-when: Dragging the rail wider misbehaves.
 */

import { markChrome } from "../../../contract/markers.ts";
import { maker, setAttribute } from "./elements.ts";
import { RAIL_MIN_WIDTH, clampRailWidth } from "./rail-width.ts";

export interface RailGrip {
  readonly node: HTMLElement;
  draw(width: number, max: number): void;
}
export interface WidthPort {
  current(): number;
  chosen(): number | null;
  set(width: number | null, keep: boolean): void;
  viewport(): number | null;
}

export const RAIL_GRIP_LABEL = "Resize the review panel";
export const RAIL_KEY_STEP = 16;
const DOUBLE_MS = 400;

export function createDoublePress(): (press: { readonly timeStamp: number }) => boolean {
  let before = -Infinity;
  return (press) => {
    const doubled = press.timeStamp - before < DOUBLE_MS;
    before = press.timeStamp;
    return doubled;
  };
}

interface Drag {
  readonly id: number;
  readonly from: number;
  readonly was: number | null;
  readonly width: number;
  moved: boolean;
}

export function createRailGrip(doc: Document, shadow: ShadowRoot, rail: HTMLElement, width: WidthPort): RailGrip {
  const node = markChrome(maker(doc)("div", "grip"));
  node.setAttribute("role", "separator");
  node.setAttribute("aria-orientation", "vertical");
  node.setAttribute("aria-label", RAIL_GRIP_LABEL);
  node.setAttribute("aria-valuemin", String(RAIL_MIN_WIDTH));
  node.tabIndex = 0;
  node.title = RAIL_GRIP_LABEL;
  const doubled = createDoublePress();
  let drag: Drag | null = null;

  function choose(next: number, keep: boolean): void {
    width.set(clampRailWidth(next, width.viewport()), keep);
  }

  function release(): void {
    if (!drag) return;
    node.removeAttribute("data-lahe-dragging");
    if (node.hasPointerCapture(drag.id)) node.releasePointerCapture(drag.id);
    rail.removeAttribute("data-lahe-resizing");
    const moved = drag.moved;
    drag = null;
    if (moved) width.set(width.chosen(), true);
  }

  function cancel(): boolean {
    if (!drag) return false;
    width.set(drag.was, false);
    release();
    return true;
  }

  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (doubled(event)) {
      release();
      width.set(null, true);
      event.preventDefault();
      return;
    }
    drag = { id: event.pointerId, from: event.clientX, was: width.chosen(), width: width.current(), moved: false };
    node.setAttribute("data-lahe-dragging", "");
    rail.setAttribute("data-lahe-resizing", "");
    event.preventDefault();
    node.focus();
    node.setPointerCapture(event.pointerId);
  });
  node.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.moved = true;
    choose(drag.width + (drag.from - event.clientX), false);
    event.preventDefault();
  });
  const end = (event: PointerEvent): void => {
    if (event.pointerId === drag?.id) release();
  };
  node.addEventListener("pointerup", end);
  node.addEventListener("pointercancel", end);
  node.addEventListener("dblclick", (event) => {
    width.set(null, true);
    event.preventDefault();
  });

  const keys: Readonly<Record<string, () => void>> = {
    ArrowLeft: () => {
      choose(width.current() + RAIL_KEY_STEP, true);
    },
    ArrowRight: () => {
      choose(width.current() - RAIL_KEY_STEP, true);
    },
    Home: () => {
      choose(RAIL_MIN_WIDTH, true);
    },
    End: () => {
      choose(width.viewport() ?? RAIL_MIN_WIDTH, true);
    }
  };
  node.addEventListener("keydown", (event) => {
    const press = keys[event.key];
    if (!press) return;
    press();
    event.preventDefault();
    event.stopPropagation();
  });
  shadow.addEventListener("keydown", (event) => {
    if (!("key" in event) || event.key !== "Escape" || !cancel()) return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    node,
    draw: (current, max) => {
      setAttribute(node, "aria-valuenow", String(current));
      setAttribute(node, "aria-valuemax", String(max));
      setAttribute(node, "aria-valuetext", String(current) + " pixels wide");
    }
  };
}
