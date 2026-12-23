/*
 * read-when: Changing when the zoom viewer may appear, or it is gone after a remount.
 */

import { isInsideOverlay, markChrome } from "../../../contract/markers.ts";
import { GROUP, shared as sharedListeners } from "../listeners.ts";
import type { ListenerHandle, ListenerRegistry } from "../listeners.ts";
import { shared as sharedHighlights } from "../protection/highlight.ts";
import type { Highlights } from "../protection/highlight.ts";
import { RAIL_ALLOWANCE_PROP, SCHEME_ATTR, SURFACE_ID } from "../protection/surface-names.ts";
import { fenceTypingKeys } from "../protection/typing-fence.ts";
import { createZoomButton } from "./zoom-button.ts";
import type { ZoomButton } from "./zoom-button.ts";
import { ZOOM_CSS } from "./zoom-css.ts";
import { copyOf, earnsButton, onlyPictureIn, pictureOf } from "./zoom-picture.ts";
import type { Picture } from "./zoom-picture.ts";
import { boxOf } from "./zoom-report.ts";
import type { Box, ZoomReport } from "./zoom-report.ts";
import { buttonSpot } from "./zoom-rules.ts";
import type { Spot } from "./zoom-rules.ts";
import { createZoomView } from "./zoom-view.ts";
import type { ZoomView } from "./zoom-view.ts";

export interface ZoomOptions {
  readonly document: Document;
  readonly window: Window & typeof globalThis;
  readonly highlights?: Pick<Highlights, "surface" | "pageScheme" | "isHidden">;
  readonly listeners?: ListenerRegistry;
  readonly blocked: () => boolean;
  readonly railOpen: () => boolean;
}
export interface Zoom {
  bind: () => void;
  teardown: () => void;
  open: (picture: Picture) => boolean;
  close: () => boolean;
  hideButton: () => void;
  info: () => ZoomReport;
  probe: (selector: string, property: string) => string | null;
  probeRect: (selector: string) => Box | null;
}

interface Built {
  readonly host: HTMLElement;
  readonly shadow: ShadowRoot;
  readonly button: ZoomButton;
  readonly view: ZoomView;
}

type Back =
  | { readonly kind: "button"; readonly picture: Picture; readonly origin: Element | null }
  | { readonly kind: "page"; readonly node: Element | null };

interface Judged {
  readonly picture: Picture | null;
  readonly earns: boolean;
}

const NOTHING_JUDGED: Judged = { picture: null, earns: false };

const isElement = (node: EventTarget | null): node is Element =>
  node !== null && "nodeType" in node && node.nodeType === 1;

const canFocus = (node: Element): node is Element & HTMLOrSVGElement => "focus" in node;

export function createZoom(options: ZoomOptions): Zoom {
  const page = options.document;
  const win = options.window;
  const highlights = options.highlights ?? sharedHighlights;
  const registry = options.listeners ?? sharedListeners;

  let built: Built | null = null;
  let handles: readonly ListenerHandle[] = [];
  let back: Back | null = null;
  let judged = NOTHING_JUDGED;
  let waiting: { readonly node: Element; readonly picture: Picture } | null = null;
  let frame: number | null = null;
  let movesSeen = 0;

  const isBlocked = (): boolean => {
    if (highlights.isHidden()) return true;
    try {
      return options.blocked();
    } catch {
      return false;
    }
  };

  const live = (): Built | null => (built?.host.isConnected ? built : null);
  const isViewing = (): boolean => (live()?.view.shown() ?? null) !== null;
  const isUp = (): boolean => (live()?.button.picture() ?? null) !== null;

  const railLeft = (): number | null => {
    const host = options.railOpen() ? page.getElementById(SURFACE_ID) : null;
    if (host === null) return null;
    const taken = parseFloat(win.getComputedStyle(host).getPropertyValue(RAIL_ALLOWANCE_PROP));
    return Number.isFinite(taken) && taken > 0 ? win.innerWidth - taken : null;
  };

  const spotFor = (picture: Picture): Spot | null =>
    buttonSpot(picture.getBoundingClientRect(), { width: win.innerWidth, height: win.innerHeight }, railLeft());

  const ensureBuilt = (): Built | null => {
    if (built?.host.isConnected) return built;
    built?.button.hide();
    built = null;
    back = null;
    const surface = highlights.surface();
    const within = surface.root ?? surface.host;
    if (within === null) return null;
    const host = page.createElement("div");
    markChrome(host);
    host.setAttribute(SCHEME_ATTR, highlights.pageScheme());
    const shadow = host.attachShadow({ mode: "closed" });
    fenceTypingKeys(shadow);
    const style = page.createElement("style");
    style.textContent = ZOOM_CSS;
    const button = createZoomButton({ document: page, window: win, spot: spotFor, open: (picture) => open(picture) });
    const view = createZoomView({ document: page, window: win, closed: () => { giveBack(); } });
    shadow.append(style, button.node, view.node);
    within.append(host);
    built = { host, shadow, button, view };
    return built;
  };

  const show = (picture: Picture, origin: Element | null): void => {
    if (isViewing() || isBlocked()) return;
    const made = ensureBuilt();
    if (made === null) return;
    made.button.keep();
    if (picture !== made.button.picture()) made.host.setAttribute(SCHEME_ATTR, highlights.pageScheme());
    made.button.show(picture, origin);
  };

  const giveBack = (): void => {
    const to = back;
    back = null;
    if (to?.kind === "button") {
      if (!to.picture.isConnected || isBlocked()) return;
      show(to.picture, to.origin);
      live()?.button.node.focus();
      return;
    }
    const node = to?.node;
    if (node && node !== page.body && node.isConnected && canFocus(node)) node.focus();
  };

  function open(picture: Picture): boolean {
    if (isViewing() || isBlocked()) return false;
    const made = ensureBuilt();
    const copy = made === null ? null : copyOf(picture, win);
    if (made === null || copy === null) return false;
    back =
      made.shadow.activeElement === made.button.node
        ? { kind: "button", picture, origin: made.button.origin() }
        : { kind: "page", node: page.activeElement };
    made.button.hide();
    made.host.setAttribute(SCHEME_ATTR, highlights.pageScheme());
    made.view.open(copy);
    return true;
  }

  const close = (): boolean => {
    const made = live();
    if (made === null || made.view.shown() === null) return false;
    made.view.close();
    return true;
  };

  const hideButton = (): void => {
    built?.button.hide();
  };

  const judge = (node: EventTarget | null): Picture | null => {
    const picture = pictureOf(node);
    if (picture !== judged.picture) judged = { picture, earns: picture !== null && earnsButton(picture, win) };
    return judged.earns ? picture : null;
  };

  const onPointerMove = (event: PointerEvent): void => {
    movesSeen += 1;
    if (isViewing()) return;
    if (isBlocked()) {
      if (isUp()) hideButton();
      return;
    }
    const picture = judge(event.target);
    if (picture === null) live()?.button.leave();
    else if (picture === live()?.button.picture()) live()?.button.keep();
    else show(picture, null);
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (!event.relatedTarget) live()?.button.leave();
  };

  const onFocusIn = (event: FocusEvent): void => {
    const node = event.target;
    if (isViewing() || isBlocked() || !isElement(node) || isInsideOverlay(node)) return;
    const own = pictureOf(node);
    const picture = own !== null && earnsButton(own, win) ? own : onlyPictureIn(node, win);
    waiting = null;
    if (picture === null) {
      live()?.button.leave();
      return;
    }
    show(picture, node);
    if (!isUp()) waiting = { node, picture };
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const button = live()?.button;
    const origin = button?.origin();
    if (event.key !== "Tab" || event.shiftKey || !button || !origin || isViewing()) return;
    if (page.activeElement !== origin) return;
    event.preventDefault();
    button.node.focus();
  };

  const onViewKey = (event: KeyboardEvent): void => {
    live()?.view.key(event);
  };

  const onFrame = (): void => {
    frame = null;
    if (isViewing()) return;
    if (isUp() || waiting === null) {
      live()?.button.follow();
      return;
    }
    if (page.activeElement !== waiting.node || !waiting.node.isConnected) {
      waiting = null;
      return;
    }
    show(waiting.picture, waiting.node);
    if (isUp()) waiting = null;
  };

  const onScrollOrResize = (): void => {
    judged = NOTHING_JUDGED;
    if ((!isUp() && waiting === null) || isViewing() || frame !== null) return;
    frame = win.requestAnimationFrame(onFrame);
  };

  const bind = (): void => {
    if (handles.length > 0) return;
    const group = GROUP.OVERLAY;
    const still = { capture: true, passive: true };
    handles = [
      registry.on(page, "pointermove", onPointerMove, still, group),
      registry.on(page, "pointerout", onPointerOut, still, group),
      registry.on(page, "focusin", onFocusIn, true, group),
      registry.on(page, "keydown", onKeyDown, true, group),
      registry.on(win, "keydown", onViewKey, true, group),
      registry.on(win, "scroll", onScrollOrResize, still, group),
      registry.on(win, "resize", onScrollOrResize, { passive: true }, group)
    ];
  };

  const teardown = (): void => {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    close();
    hideButton();
    for (const handle of handles) handle.off();
    handles = [];
    built?.host.remove();
    built = null;
  };

  const info = (): ZoomReport => {
    const made = live();
    const picture = made?.button.picture() ?? null;
    const viewing = made?.view.shown() ?? null;
    const button = {
      shown: picture !== null,
      focused: made !== null && made.shadow.activeElement === made.button.node,
      hidePending: made?.button.isWaitingToHide() ?? false,
      opacity: made === null ? 0 : Number(win.getComputedStyle(made.button.node).opacity),
      movesSeen,
      rect: made !== null && picture !== null ? boxOf(made.button.node) : null,
      targetId: picture?.id || null,
      targetTag: picture?.tagName.toLowerCase() ?? null
    };
    if (made === null || viewing === null) return { button, viewer: { open: false } };
    const { copy, view, label } = viewing;
    const { controls } = made.view;
    return {
      button,
      viewer: {
        open: true,
        kind: copy.kind,
        scale: view.scale,
        x: view.x,
        y: view.y,
        width: copy.width,
        height: copy.height,
        label,
        scheme: made.host.getAttribute(SCHEME_ATTR),
        contentRect: boxOf(made.view.content),
        markup: copy.kind === "svg" ? copy.node.outerHTML : null,
        src: "src" in copy.node ? copy.node.src : null,
        controls: {
          out: boxOf(controls.out),
          in: boxOf(controls.in),
          fit: boxOf(controls.fit),
          actual: boxOf(controls.actual),
          close: boxOf(controls.close)
        }
      }
    };
  };

  const inCopy = (selector: string): Element | null => {
    const made = live();
    return made === null || made.view.shown() === null ? null : made.view.content.querySelector(selector);
  };

  return {
    bind,
    teardown,
    open,
    close,
    hideButton,
    info,
    probe: (selector, property) => {
      const node = inCopy(selector);
      return node === null ? null : win.getComputedStyle(node).getPropertyValue(property);
    },
    probeRect: (selector) => {
      const node = inCopy(selector);
      return node === null ? null : boxOf(node);
    }
  };
}
