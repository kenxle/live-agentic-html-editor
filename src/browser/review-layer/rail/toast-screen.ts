/*
 * read-when: Changing how a toast is pressed, dragged or placed.
 */

import { markChrome } from "../../../contract/markers.ts";
import { boxOf, maker, setHidden, setText } from "./elements.ts";
import type { Box } from "./elements.ts";
import { RAIL_EDGE_GAP } from "./rail-width.ts";
import { createSwipe, shouldDismissSwipe, toastSwipeThreshold } from "./toast-swipe.ts";
import type { Swipe } from "./toast-swipe.ts";
import type { Toast, ToastScreen, ToastStack } from "./toast-stack.ts";

export const TOAST_OUT_MS = 120;
const TOAST_SPRING_MS = 160;
const TOAST_RAIL_GAP = 8;
const TOAST_MIN_WIDTH = 220;

export interface ToastBoxes {
  readonly rect: Box;
  readonly closeRect: Box | null;
}
export interface ToastColumn extends ToastScreen {
  readonly node: HTMLElement;
  place(allowance: number | null): void;
  boxes(id: string): ToastBoxes | null;
}

interface Drawn {
  readonly node: HTMLElement;
  swipe: Swipe | null;
  dragged: boolean;
  hovered: boolean;
}

export function createToastColumn(doc: Document, stack: ToastStack): ToastColumn {
  const make = maker(doc);
  const host = markChrome(make("div", "toasts"));
  host.hidden = true;
  const more = markChrome(make("div", "toast__more", ""));
  more.hidden = true;
  host.appendChild(more);
  const drawn = new Map<string, Drawn>();
  const leaving = new Set<Node>();
  let standing = 0;

  function reducedMotion(): boolean {
    return doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  }

  function showHost(): void {
    setHidden(host, standing === 0 && leaving.size === 0);
  }

  function spring(node: HTMLElement): void {
    node.style.transition = reducedMotion()
      ? "none"
      : "transform " + String(TOAST_SPRING_MS) + "ms cubic-bezier(.2,.7,.3,1), opacity " + String(TOAST_SPRING_MS) + "ms ease-out";
    node.style.transform = "";
    node.style.opacity = "";
  }

  function follow(node: HTMLElement, dx: number): void {
    node.style.transform = "translateX(" + String(Math.round(dx)) + "px)";
    const span = Math.max(1, toastSwipeThreshold(node.offsetWidth));
    node.style.opacity = String(1 - (dx > 0 ? Math.min(0.75, dx / (span * 1.4)) : 0));
  }

  function fling(node: HTMLElement, id: string): void {
    if (!reducedMotion()) {
      const out = String(TOAST_OUT_MS) + "ms ease-out";
      node.style.transition = "transform " + out + ", opacity " + out;
      node.style.transform = "translateX(" + String(Math.round(node.offsetWidth + 48)) + "px)";
      node.style.opacity = "0";
    }
    stack.dismiss(id);
  }

  function release(entry: Drawn, pointerId: number): void {
    entry.swipe = null;
    if (entry.node.hasPointerCapture(pointerId)) entry.node.releasePointerCapture(pointerId);
    entry.node.removeAttribute("data-lahe-dragging");
  }

  function bindSwipe(entry: Drawn, id: string, close: HTMLElement): void {
    const { node } = entry;
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.target === close) return;
      entry.dragged = false;
      entry.swipe = createSwipe(event);
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        return;
      }
    });
    node.addEventListener("pointermove", (event) => {
      const swipe = entry.swipe;
      if (!swipe || event.pointerId !== swipe.id) return;
      const begun = swipe.moved();
      const step = swipe.move(event);
      if (step === "scroll") entry.swipe = null;
      if (step !== "drag") return;
      if (!begun) {
        entry.dragged = true;
        node.style.animation = "none";
        node.style.transition = "none";
        node.setAttribute("data-lahe-dragging", "true");
        stack.hold(id, true);
      }
      follow(node, swipe.gesture(node.offsetWidth).dx);
      event.preventDefault();
    });
    node.addEventListener("pointerup", (event) => {
      const swipe = entry.swipe;
      if (!swipe || event.pointerId !== swipe.id) return;
      release(entry, event.pointerId);
      if (!swipe.moved()) return;
      if (shouldDismissSwipe(swipe.gesture(node.offsetWidth))) {
        fling(node, id);
        return;
      }
      spring(node);
      stack.hold(id, false);
    });
    node.addEventListener("pointercancel", (event) => {
      if (event.pointerId !== entry.swipe?.id) return;
      release(entry, event.pointerId);
      spring(node);
      stack.hold(id, false);
    });
  }

  function build(toast: Toast): Drawn {
    const node = markChrome(make("div", "toast"));
    node.setAttribute("role", "status");
    node.setAttribute("data-lahe-toast", toast.id);
    node.setAttribute("data-lahe-sticky", toast.sticky ? "true" : "false");
    node.tabIndex = 0;

    const body = make("span", "toast__body");
    body.appendChild(make("span", "toast__label", toast.label));
    body.appendChild(make("span", "toast__text", toast.text));
    body.appendChild(make("span", "toast__about", toast.about ?? ""));
    node.appendChild(body);

    const close = make("button", "toast__x", "×");
    close.setAttribute("type", "button");
    close.setAttribute("aria-label", "Dismiss");
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      stack.dismiss(toast.id);
    });
    node.appendChild(close);

    const entry: Drawn = { node, swipe: null, dragged: false, hovered: false };
    node.addEventListener("click", () => {
      if (!entry.dragged) stack.open(toast.id);
    });
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        stack.open(toast.id);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        stack.dismiss(stack.list()[0]?.id ?? toast.id);
      }
    });
    node.addEventListener("mouseenter", () => {
      entry.hovered = true;
      stack.hold(toast.id, true);
    });
    node.addEventListener("mouseleave", () => {
      entry.hovered = false;
      stack.hold(toast.id, false);
    });
    bindSwipe(entry, toast.id, close);
    return entry;
  }

  function seen(id: string, entry: Drawn): void {
    const start = (): void => {
      if (entry.node.parentNode === host && !entry.hovered) stack.hold(id, false);
    };
    const view = doc.defaultView;
    if (view) view.requestAnimationFrame(start);
    else start();
  }

  return {
    node: host,
    draw: (shown, hidden) => {
      const live = new Set<Node>([more]);
      let before: Node = more;
      for (const toast of [...shown].reverse()) {
        let entry = drawn.get(toast.id);
        if (!entry) {
          entry = build(toast);
          drawn.set(toast.id, entry);
        }
        const arriving = entry.node.parentNode !== host;
        if (arriving) {
          entry.hovered = false;
          host.insertBefore(entry.node, before);
        }
        before = entry.node;
        live.add(entry.node);
        if (arriving) seen(toast.id, entry);
      }
      for (const child of [...host.childNodes]) {
        if (!live.has(child) && !leaving.has(child)) child.remove();
      }
      setText(more, hidden > 0 ? "+" + String(hidden) + " more" : "");
      setHidden(more, hidden < 1);
      standing = shown.length;
      showHost();
    },
    leave: (id) => {
      const node = drawn.get(id)?.node;
      drawn.delete(id);
      if (!node?.parentNode) return;
      const view = doc.defaultView;
      if (!view) {
        node.remove();
        return;
      }
      node.setAttribute("data-lahe-leaving", "true");
      leaving.add(node);
      view.setTimeout(() => {
        leaving.delete(node);
        node.remove();
        showHost();
      }, TOAST_OUT_MS);
    },
    place: (allowance) => {
      if (allowance === null) {
        host.style.right = "";
        host.style.maxWidth = "";
        return;
      }
      const right = allowance + TOAST_RAIL_GAP;
      host.style.right = String(right) + "px";
      const view = doc.defaultView;
      if (view) host.style.maxWidth = String(Math.max(TOAST_MIN_WIDTH, view.innerWidth - right - RAIL_EDGE_GAP)) + "px";
    },
    boxes: (id) => {
      const node = drawn.get(id)?.node;
      if (!node) return null;
      const close = node.querySelector(".toast__x");
      return { rect: boxOf(node), closeRect: close ? boxOf(close) : null };
    }
  };

}
