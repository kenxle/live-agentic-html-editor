/*
 * read-when: The collapsed pill shows the wrong thing, or cannot be moved.
 */

import type { PillSpot } from "../storage/preferences.ts";
import { maker, setAttribute, setHidden, setText } from "./elements.ts";
import { PILL_TITLE } from "./head-words.ts";
import type { StatusView } from "./status-words.ts";

export interface PillView {
  readonly held: number;
  readonly late: string | null;
  readonly title: string;
  readonly open: number;
  readonly total: number;
  readonly fresh: number;
}
export interface Pill {
  readonly node: HTMLElement;
  readonly dot: HTMLElement;
  draw(view: PillView): void;
  drawDot(view: StatusView): void;
  place(spot: PillSpot | null): void;
  release(): void;
}

const DRAG_SLOP = 5;
const EDGE_GAP = 8;

export function spotFromRect(
  rect: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number },
  view: { readonly width: number; readonly height: number }
): PillSpot {
  const fromRight = Math.max(0, view.width - rect.right);
  const fromBottom = Math.max(0, view.height - rect.bottom);
  return {
    h: rect.left <= fromRight ? "left" : "right",
    x: Math.round(Math.max(0, Math.min(rect.left, fromRight))),
    v: rect.top <= fromBottom ? "top" : "bottom",
    y: Math.round(Math.max(0, Math.min(rect.top, fromBottom)))
  };
}

function within(value: number, max: number): number {
  return Math.min(Math.max(value, EDGE_GAP), max);
}

interface Drag {
  readonly id: number;
  readonly startX: number;
  readonly startY: number;
  readonly grabX: number;
  readonly grabY: number;
  moved: boolean;
}

export function createPill(doc: Document, on: { open(): void; moved(spot: PillSpot): void }): Pill {
  const make = maker(doc);
  const node = make("button", "pill");
  node.hidden = true;
  node.setAttribute("type", "button");
  node.setAttribute("aria-label", PILL_TITLE);
  node.title = PILL_TITLE;
  const dot = make("span", "mark pill__dot");
  dot.setAttribute("aria-hidden", "true");
  node.appendChild(dot);
  node.appendChild(make("span", undefined, "Lahe"));
  const count = make("span", "pill__count", "0");
  node.appendChild(count);
  const wait = make("span", "pill__wait", "");
  node.appendChild(wait);
  const jewel = make("span", "pill__jewel");
  jewel.hidden = true;
  node.appendChild(jewel);

  let drag: Drag | null = null;
  let spot: PillSpot | null = null;

  function viewport(): { readonly width: number; readonly height: number } | null {
    const view = doc.defaultView;
    return view ? { width: view.innerWidth, height: view.innerHeight } : null;
  }

  function place(next: PillSpot | null): void {
    spot = next;
    const { style } = node;
    if (!next) {
      style.left = "";
      style.top = "";
      style.right = "";
      style.bottom = "";
      return;
    }
    const view = viewport();
    const x = within(next.x, view ? Math.max(0, view.width - node.offsetWidth - EDGE_GAP) : next.x);
    const y = within(next.y, view ? Math.max(0, view.height - node.offsetHeight - EDGE_GAP) : next.y);
    style.left = next.h === "left" ? String(x) + "px" : "auto";
    style.right = next.h === "right" ? String(x) + "px" : "auto";
    style.top = next.v === "top" ? String(y) + "px" : "auto";
    style.bottom = next.v === "bottom" ? String(y) + "px" : "auto";
  }

  function follow(event: PointerEvent, held: Drag): void {
    const view = viewport();
    if (!view) return;
    const across = (span: number, size: number): number => Math.max(EDGE_GAP, span - size - EDGE_GAP);
    node.style.left = String(within(event.clientX - held.grabX, across(view.width, node.offsetWidth))) + "px";
    node.style.top = String(within(event.clientY - held.grabY, across(view.height, node.offsetHeight))) + "px";
    node.style.right = "auto";
    node.style.bottom = "auto";
    event.preventDefault();
  }

  function land(event: PointerEvent): void {
    if (event.pointerId !== drag?.id) return;
    node.removeAttribute("data-lahe-dragging");
    if (!drag.moved) {
      drag = null;
      return;
    }
    const view = viewport();
    if (view) on.moved(spotFromRect(node.getBoundingClientRect(), view));
  }

  node.addEventListener("click", (event) => {
    const dragged = drag?.moved === true;
    drag = null;
    if (!dragged) {
      on.open();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });
  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const rect = node.getBoundingClientRect();
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      moved: false
    };
    node.setPointerCapture(event.pointerId);
  });
  node.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.startX) <= DRAG_SLOP && Math.abs(event.clientY - drag.startY) <= DRAG_SLOP) return;
      drag.moved = true;
      node.setAttribute("data-lahe-dragging", "true");
    }
    follow(event, drag);
  });
  node.addEventListener("pointerup", land);
  node.addEventListener("pointercancel", (event) => {
    land(event);
    drag = null;
  });

  const replace = (): void => {
    if (spot) place(spot);
  };
  doc.defaultView?.addEventListener("resize", replace);
  doc.defaultView?.addEventListener("orientationchange", replace);

  return {
    node,
    dot,
    draw: (view) => {
      const held = view.held > 0;
      setAttribute(node, "data-lahe-held", held ? "true" : null);
      setAttribute(node, "data-lahe-late", held ? null : view.late === null ? "" : "true");
      setText(wait, held ? String(view.held) + " held" : (view.late ?? ""));
      setAttribute(node, "title", view.title);
      setAttribute(node, "aria-label", view.title);
      setText(count, view.total ? String(view.open) + " (" + String(view.total) + ")" : "");
      setHidden(count, view.total === 0);
      setText(jewel, view.fresh ? String(view.fresh) : "");
      setHidden(jewel, view.fresh === 0);
    },
    drawDot: (view) => {
      setAttribute(dot, "data-status", view.status ?? "");
      setAttribute(dot, "data-agent", view.agentState ?? "");
      setAttribute(dot, "data-loud", view.loud ? "true" : "");
    },
    place,
    release: () => {
      doc.defaultView?.removeEventListener("resize", replace);
      doc.defaultView?.removeEventListener("orientationchange", replace);
    }
  };
}
