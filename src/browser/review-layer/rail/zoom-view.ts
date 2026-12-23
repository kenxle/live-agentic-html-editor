/*
 * read-when: Changing panning, zooming or the keys of the zoom view.
 */

import { ZOOM_WORDS } from "./zoom-css.ts";
import type { PictureCopy } from "./zoom-picture.ts";
import { KEY_ZOOM, PAN_STEP, fitView, percentLabel, wheelFactor, zoomAbout } from "./zoom-rules.ts";
import type { View } from "./zoom-rules.ts";

export type ZoomControl = "out" | "in" | "fit" | "actual" | "close";
export interface ZoomView {
  readonly node: HTMLElement;
  readonly content: HTMLElement;
  readonly controls: Readonly<Record<ZoomControl, HTMLButtonElement>>;
  open(copy: PictureCopy): void;
  close(): void;
  key(event: KeyboardEvent): void;
  shown(): { readonly copy: PictureCopy; readonly view: View; readonly label: string } | null;
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly from: View;
  readonly onGround: boolean;
  moved: boolean;
}

const DRAG_SLOP = 4;
const VIEW_KEYS: ReadonlySet<string> = new Set([" ", "PageUp", "PageDown", "Home", "End"]);
const TAB_ORDER: readonly ZoomControl[] = ["out", "in", "fit", "actual", "close"];

const isNode = (target: EventTarget | null): target is Node => target !== null && "nodeType" in target;

const gestureOf = (event: Event): { scale: number; x: number; y: number } =>
  "scale" in event && "clientX" in event && "clientY" in event
    ? { scale: Number(event.scale), x: Number(event.clientX), y: Number(event.clientY) }
    : { scale: 1, x: 0, y: 0 };

export function createZoomView(options: {
  readonly document: Document;
  readonly window: Window;
  readonly closed: () => void;
}): ZoomView {
  const page = options.document;
  const win = options.window;

  const element = <Tag extends keyof HTMLElementTagNameMap>(
    tag: Tag,
    className: string,
    text?: string
  ): HTMLElementTagNameMap[Tag] => {
    const made = page.createElement(tag);
    made.className = className;
    if (text !== undefined) made.textContent = text;
    return made;
  };

  const control = (label: string, text: string): HTMLButtonElement => {
    const made = element("button", "zv__btn", text);
    made.type = "button";
    made.setAttribute("aria-label", label);
    made.title = label;
    return made;
  };

  const node = element("div", "zv");
  node.hidden = true;
  node.tabIndex = -1;
  node.setAttribute("role", "dialog");
  node.setAttribute("aria-modal", "true");
  node.setAttribute("aria-label", ZOOM_WORDS.DIALOG);
  const content = element("div", "zv__content");
  const bar = element("div", "zv__bar");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", ZOOM_WORDS.TOOLBAR);
  const percent = element("span", "zv__pct", "100%");
  percent.setAttribute("aria-live", "polite");
  const controls: Readonly<Record<ZoomControl, HTMLButtonElement>> = {
    out: control(ZOOM_WORDS.ZOOM_OUT, "−"),
    in: control(ZOOM_WORDS.ZOOM_IN, "+"),
    fit: control(ZOOM_WORDS.FIT, "Fit"),
    actual: control(ZOOM_WORDS.ACTUAL, "100%"),
    close: control(ZOOM_WORDS.CLOSE, "×")
  };
  bar.append(
    controls.out,
    percent,
    controls.in,
    element("span", "zv__sep"),
    controls.fit,
    controls.actual,
    element("span", "zv__sep"),
    controls.close
  );
  node.append(content, bar);

  let open: { readonly copy: PictureCopy; view: View } | null = null;
  let press: Press | null = null;
  let gestureBase = 1;

  const size = (): { width: number; height: number } => ({ width: win.innerWidth, height: win.innerHeight });

  const paint = (next: View): void => {
    if (open === null) return;
    open.view = next;
    content.style.left = String(next.x) + "px";
    content.style.top = String(next.y) + "px";
    content.style.width = String(open.copy.width * next.scale) + "px";
    content.style.height = String(open.copy.height * next.scale) + "px";
    percent.textContent = percentLabel(next.scale);
  };

  const fit = (): void => {
    if (open !== null) paint(fitView(size(), open.copy));
  };
  const actual = (): void => {
    if (open === null) return;
    paint({ scale: 1, x: (win.innerWidth - open.copy.width) / 2, y: (win.innerHeight - open.copy.height) / 2 });
  };
  const zoomTo = (scale: number, x: number, y: number): void => {
    if (open !== null) paint(zoomAbout(open.view, scale, x, y));
  };
  const zoomBy = (factor: number, x = win.innerWidth / 2, y = win.innerHeight / 2): void => {
    zoomTo((open?.view.scale ?? 1) * factor, x, y);
  };
  const panBy = (dx: number, dy: number): void => {
    if (open !== null) paint({ scale: open.view.scale, x: open.view.x + dx, y: open.view.y + dy });
  };

  const close = (): void => {
    if (open === null) return;
    open = null;
    press = null;
    node.hidden = true;
    node.removeAttribute("data-dragging");
    content.textContent = "";
    options.closed();
  };

  const tab = (back: boolean): void => {
    const root = node.getRootNode();
    const focused = "activeElement" in root ? root.activeElement : null;
    const at = TAB_ORDER.findIndex((name) => controls[name] === focused);
    const last = TAB_ORDER.length - 1;
    const next = back ? (at <= 0 ? last : at - 1) : at === -1 || at === last ? 0 : at + 1;
    const name = TAB_ORDER[next];
    if (name !== undefined) controls[name].focus();
  };

  const act = (event: KeyboardEvent): boolean => {
    const step = event.shiftKey ? PAN_STEP * 4 : PAN_STEP;
    switch (event.key) {
      case "Escape":
        close();
        return true;
      case "+":
      case "=":
        zoomBy(KEY_ZOOM);
        return true;
      case "-":
      case "_":
        zoomBy(1 / KEY_ZOOM);
        return true;
      case "0":
        fit();
        return true;
      case "1":
        actual();
        return true;
      case "ArrowLeft":
        panBy(step, 0);
        return true;
      case "ArrowRight":
        panBy(-step, 0);
        return true;
      case "ArrowUp":
        panBy(0, step);
        return true;
      case "ArrowDown":
        panBy(0, -step);
        return true;
      case "Tab":
        tab(event.shiftKey);
        return true;
      default:
        return VIEW_KEYS.has(event.key);
    }
  };

  const isOnGround = (x: number, y: number): boolean =>
    [content, bar].every((part) => {
      const rect = part.getBoundingClientRect();
      return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
    });

  const inBar = (target: EventTarget | null): boolean => isNode(target) && bar.contains(target);

  const capture = (pointerId: number): boolean => {
    try {
      node.setPointerCapture(pointerId);
      return true;
    } catch {
      return false;
    }
  };

  const release = (event: PointerEvent): void => {
    if (press === null || event.pointerId !== press.id) return;
    const was = press;
    press = null;
    node.removeAttribute("data-dragging");
    const clicked = event.type === "pointerup" && !was.moved && was.onGround;
    if (clicked && isOnGround(event.clientX, event.clientY)) close();
  };

  controls.in.addEventListener("click", () => {
    zoomBy(KEY_ZOOM);
  });
  controls.out.addEventListener("click", () => {
    zoomBy(1 / KEY_ZOOM);
  });
  controls.fit.addEventListener("click", fit);
  controls.actual.addEventListener("click", actual);
  controls.close.addEventListener("click", close);

  node.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(wheelFactor(event, win.innerHeight), event.clientX, event.clientY);
    },
    { passive: false }
  );
  node.addEventListener("gesturestart", (event) => {
    event.preventDefault();
    gestureBase = open?.view.scale ?? 1;
  });
  node.addEventListener("gesturechange", (event) => {
    event.preventDefault();
    const gesture = gestureOf(event);
    zoomTo(gestureBase * gesture.scale, gesture.x, gesture.y);
  });
  node.addEventListener(
    "touchmove",
    (event) => {
      event.preventDefault();
    },
    { passive: false }
  );
  node.addEventListener("pointerdown", (event) => {
    if (open === null || event.button !== 0 || inBar(event.target)) return;
    event.preventDefault();
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: open.view,
      onGround: isOnGround(event.clientX, event.clientY),
      moved: false
    };
    capture(event.pointerId);
    node.focus();
  });
  node.addEventListener("pointermove", (event) => {
    if (press === null || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.moved && Math.abs(dx) + Math.abs(dy) > DRAG_SLOP) {
      press.moved = true;
      node.setAttribute("data-dragging", "true");
    }
    if (open !== null) paint({ scale: open.view.scale, x: press.from.x + dx, y: press.from.y + dy });
  });
  node.addEventListener("pointerup", release);
  node.addEventListener("pointercancel", release);
  node.addEventListener(
    "click",
    (event) => {
      if (!inBar(event.target)) event.preventDefault();
    },
    true
  );

  return {
    node,
    content,
    controls,
    open: (copy) => {
      content.textContent = "";
      content.style.background = copy.backdrop;
      content.append(copy.node);
      open = { copy, view: { scale: 1, x: 0, y: 0 } };
      node.hidden = false;
      fit();
      node.focus();
    },
    close,
    key: (event) => {
      if (open === null) return;
      event.stopPropagation();
      if (act(event)) event.preventDefault();
    },
    shown: () => (open === null ? null : { copy: open.copy, view: open.view, label: percent.textContent })
  };
}
