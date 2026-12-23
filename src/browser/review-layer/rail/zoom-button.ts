/*
 * read-when: The magnifier stands in the wrong place, stays, or goes too early.
 */

import { MAGNIFIER_ICON, ZOOM_WORDS } from "./zoom-css.ts";
import type { Picture } from "./zoom-picture.ts";
import type { Spot } from "./zoom-rules.ts";

export interface ZoomButton {
  readonly node: HTMLButtonElement;
  show(picture: Picture, from: Element | null): boolean;
  keep(): void;
  leave(): void;
  hide(): void;
  follow(): void;
  picture(): Picture | null;
  origin(): Element | null;
  isWaitingToHide(): boolean;
}

const HIDE_DELAY_MS = 250;

const canFocus = (node: Element): node is Element & HTMLOrSVGElement => "focus" in node;

export function createZoomButton(options: {
  readonly document: Document;
  readonly window: Window;
  readonly spot: (picture: Picture) => Spot | null;
  readonly open: (picture: Picture) => void;
}): ZoomButton {
  const node = options.document.createElement("button");
  node.className = "zbtn";
  node.type = "button";
  node.setAttribute("aria-label", ZOOM_WORDS.OPEN);
  node.title = ZOOM_WORDS.OPEN;
  node.innerHTML = MAGNIFIER_ICON;

  let on: Picture | null = null;
  let from: Element | null = null;
  let pointerOn = false;
  let timer: number | null = null;

  const hasFocus = (): boolean => {
    const root = node.getRootNode();
    return "activeElement" in root && root.activeElement === node;
  };

  const keep = (): void => {
    if (timer !== null) options.window.clearTimeout(timer);
    timer = null;
  };

  const hide = (): void => {
    keep();
    if (hasFocus()) node.blur();
    node.removeAttribute("data-shown");
    on = null;
    from = null;
    pointerOn = false;
  };

  const leave = (): void => {
    if (pointerOn) {
      keep();
      return;
    }
    if (on === null || timer !== null) return;
    timer = options.window.setTimeout(() => {
      timer = null;
      if (!pointerOn && !hasFocus()) hide();
    }, HIDE_DELAY_MS);
  };

  const place = (picture: Picture): boolean => {
    const spot = options.spot(picture);
    if (spot === null) return false;
    node.style.transform = "translate(" + String(Math.round(spot.left)) + "px," + String(Math.round(spot.top)) + "px)";
    return true;
  };

  node.addEventListener("pointerenter", () => {
    pointerOn = true;
    keep();
  });
  node.addEventListener("pointerleave", () => {
    pointerOn = false;
    leave();
  });
  node.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (on !== null) options.open(on);
  });
  node.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !from?.isConnected || !canFocus(from)) return;
    if (event.shiftKey) event.preventDefault();
    from.focus();
  });
  node.addEventListener("blur", () => {
    if (!pointerOn) leave();
  });

  return {
    node,
    show: (picture, origin) => {
      keep();
      on = picture;
      from = origin;
      if (!place(picture)) {
        hide();
        return false;
      }
      node.setAttribute("data-shown", "true");
      return true;
    },
    keep,
    leave,
    hide,
    follow: () => {
      if (on !== null && !place(on)) hide();
    },
    picture: () => on,
    origin: () => from,
    isWaitingToHide: () => timer !== null
  };
}
