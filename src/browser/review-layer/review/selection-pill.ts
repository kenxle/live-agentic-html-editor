/*
 * read-when: The pill is in the wrong place, or its buttons do the wrong thing.
 */

import { markChrome } from "../../../contract/markers.ts";
import { railRoomOf } from "./box-place.ts";
import type { Edges } from "./box-place.ts";
import type { Viewport } from "./box-size.ts";
import { PILL_BTN_CLASS, PILL_CLASS, PILL_TIP_CLASS } from "./pill-styles.ts";

export type PillAction = "comment" | "edit";
export type PillPlacement = "above" | "below";

interface PlatformNames {
  readonly platform: string;
  readonly userAgent: string;
}

function platformName(): string {
  if (typeof navigator === "undefined") return "";
  const hints: unknown = "userAgentData" in navigator ? navigator.userAgentData : null;
  if (typeof hints === "object" && hints !== null && "platform" in hints && typeof hints.platform === "string") {
    if (hints.platform) return hints.platform;
  }
  const names: PlatformNames = navigator;
  return names.platform || names.userAgent;
}

const IS_MAC = /mac/i.test(platformName());
const PRIMARY_CAP = IS_MAC ? "⌘" : "Ctrl";
const SHIFT_CAP = IS_MAC ? "⇧" : "Shift";

export const POPOVER_KEYS: Readonly<Record<PillAction, readonly string[]>> = {
  comment: [PRIMARY_CAP, SHIFT_CAP, "C"],
  edit: [PRIMARY_CAP, SHIFT_CAP, "E"]
};

export interface PillSpot {
  readonly top: number;
  readonly left: number;
  readonly placement: PillPlacement;
}
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface PillReport {
  readonly visible: boolean;
  readonly placement: PillPlacement;
  readonly rect: PixelBox;
  readonly buttons: readonly {
    readonly action: PillAction;
    readonly label: string;
    readonly keys: readonly string[];
    readonly rect: PixelBox;
  }[];
  readonly tooltip: {
    readonly visible: boolean;
    readonly for: PillAction | null;
    readonly keys: readonly string[] | null;
    readonly text: string | null;
  };
}
export interface PillStyleReport {
  readonly userSelect: string | null;
  readonly drag: string | null;
  readonly buttons: readonly (string | null)[];
}
export interface SelectionPill {
  show: (range: Range, upward: boolean) => void;
  hide: () => void;
  isShown: () => boolean;
  setDragging: (dragging: boolean) => void;
  report: () => PillReport;
  styles: () => PillStyleReport;
  forget: () => void;
}

interface Offer {
  readonly action: PillAction;
  readonly label: string;
  readonly aria: string;
}

const OFFERS: readonly Offer[] = [
  { action: "comment", label: "Comment", aria: "Comment on this selection" },
  { action: "edit", label: "Edit", aria: "Edit the block holding this selection" }
];

const GAP = 8;

interface Button {
  readonly offer: Offer;
  readonly node: HTMLButtonElement;
}
interface Built {
  readonly node: HTMLElement;
  readonly tip: HTMLElement;
  readonly buttons: readonly Button[];
}

export function spotFor(facts: {
  readonly end: Edges;
  readonly upward: boolean;
  readonly size: Viewport;
  readonly railRoom: number;
  readonly viewport: Viewport;
}): PillSpot {
  const { end, size, viewport } = facts;
  let placement: PillPlacement = "above";
  let top = end.top - size.height - GAP;
  if (top < GAP) {
    placement = "below";
    top = end.bottom + GAP;
  }
  if (top > viewport.height - size.height - GAP) top = Math.max(GAP, viewport.height - size.height - GAP);
  const clearOfRail = viewport.width - facts.railRoom - size.width - GAP;
  const rightLimit = clearOfRail > GAP ? clearOfRail : viewport.width - size.width - GAP;
  const centred = (facts.upward ? end.left : end.right) - size.width / 2;
  return { top, left: Math.max(GAP, Math.min(centred, rightLimit)), placement };
}

function pixels(node: Element): PixelBox {
  const rect = node.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

const NOWHERE: PixelBox = { x: 0, y: 0, width: 0, height: 0 };

export function createSelectionPill(options: {
  readonly document: Document | null;
  readonly window: (Window & typeof globalThis) | null;
  readonly surface: () => ShadowRoot | null;
  readonly run: (action: PillAction) => void;
}): SelectionPill {
  const page = options.document;
  const view = options.window;
  let built: Built | null = null;
  let shown = false;
  let dragging = false;
  let placement: PillPlacement = "above";
  let tipFor: PillAction | null = null;

  const pressEditChord = (within: Document): void => {
    if (!view) return;
    within.dispatchEvent(
      new view.KeyboardEvent("keydown", {
        key: "e",
        code: "KeyE",
        metaKey: IS_MAC,
        ctrlKey: !IS_MAC,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        composed: true
      })
    );
  };

  const hideTip = (): void => {
    tipFor = null;
    built?.tip.setAttribute("data-lahe-shown", "false");
  };

  const showTip = (within: Document, action: PillAction): void => {
    if (!built || !shown) return;
    tipFor = action;
    const { node, tip, buttons } = built;
    tip.textContent = "";
    for (const key of POPOVER_KEYS[action]) {
      const cap = within.createElement("kbd");
      cap.className = "lahe-sel-cap";
      cap.textContent = key;
      tip.append(cap);
    }
    const button = buttons.find((each) => each.offer.action === action);
    if (button) {
      const pill = node.getBoundingClientRect();
      const own = button.node.getBoundingClientRect();
      tip.style.left = String(Math.round(own.left + own.width / 2 - pill.left)) + "px";
    }
    tip.setAttribute("data-lahe-shown", "true");
  };

  const buttonFor = (within: Document, offer: Offer): HTMLButtonElement => {
    const button = within.createElement("button");
    button.type = "button";
    button.className = PILL_BTN_CLASS;
    button.setAttribute("data-lahe-action", offer.action);
    button.setAttribute("aria-label", offer.aria + " (" + POPOVER_KEYS[offer.action].join("") + ")");
    button.textContent = offer.label;
    markChrome(button);
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (offer.action === "edit") pressEditChord(within);
      options.run(offer.action);
    });
    const tipHere = (): void => {
      showTip(within, offer.action);
    };
    button.addEventListener("mouseenter", tipHere);
    button.addEventListener("mouseleave", hideTip);
    button.addEventListener("focus", tipHere);
    button.addEventListener("blur", hideTip);
    return button;
  };

  const made = (): Built | null => {
    if (built?.node.isConnected) return built;
    const surface = page ? options.surface() : null;
    if (!page || !surface) return null;
    const node = page.createElement("div");
    node.className = PILL_CLASS;
    node.setAttribute("role", "toolbar");
    node.setAttribute("aria-label", "What to do with this selection");
    node.setAttribute("data-lahe-placement", "above");
    node.setAttribute("data-lahe-drag", String(dragging));
    markChrome(node);
    const tip = page.createElement("span");
    tip.className = PILL_TIP_CLASS;
    markChrome(tip);
    const buttons = OFFERS.map((offer, index) => {
      if (index > 0) {
        const separator = page.createElement("span");
        separator.className = "lahe-sel-sep";
        markChrome(separator);
        node.append(separator);
      }
      const button = buttonFor(page, offer);
      node.append(button);
      return { offer, node: button };
    });
    node.append(tip);
    surface.append(node);
    built = { node, tip, buttons };
    return built;
  };

  const place = (node: HTMLElement, range: Range, upward: boolean, within: Window): void => {
    const rects = range.getClientRects();
    const end = (upward ? rects[0] : rects[rects.length - 1]) ?? range.getBoundingClientRect();
    const spot = spotFor({
      end,
      upward,
      size: node.getBoundingClientRect(),
      railRoom: railRoomOf(page, within),
      viewport: { width: within.innerWidth, height: within.innerHeight }
    });
    placement = spot.placement;
    node.setAttribute("data-lahe-placement", placement);
    node.style.top = String(Math.round(spot.top)) + "px";
    node.style.left = String(Math.round(spot.left)) + "px";
  };

  const visible = (): Built | null => (shown && built?.node.isConnected ? built : null);

  return {
    show: (range, upward) => {
      const pill = made();
      if (!pill || !view) return;
      pill.node.setAttribute("data-lahe-shown", "true");
      shown = true;
      hideTip();
      place(pill.node, range, upward, view);
    },
    hide: () => {
      shown = false;
      hideTip();
      built?.node.setAttribute("data-lahe-shown", "false");
    },
    isShown: () => shown,
    setDragging: (next) => {
      dragging = next;
      built?.node.setAttribute("data-lahe-drag", String(next));
    },
    report: () => {
      const pill = visible();
      const tipped = pill ? tipFor : null;
      return {
        visible: pill !== null,
        placement,
        rect: pill ? pixels(pill.node) : NOWHERE,
        buttons: (pill?.buttons ?? []).map(({ offer, node }) => ({
          action: offer.action,
          label: offer.label,
          keys: [...POPOVER_KEYS[offer.action]],
          rect: pixels(node)
        })),
        tooltip: {
          visible: tipped !== null,
          for: tipped,
          keys: tipped ? [...POPOVER_KEYS[tipped]] : null,
          text: tipped && pill ? pill.tip.textContent : null
        }
      };
    },
    styles: () => {
      if (!built || !view) return { userSelect: null, drag: null, buttons: [] };
      const read = (node: Element): string | null => {
        const style = view.getComputedStyle(node);
        return style.userSelect || style.getPropertyValue("-webkit-user-select") || null;
      };
      return {
        userSelect: read(built.node),
        drag: built.node.getAttribute("data-lahe-drag"),
        buttons: built.buttons.map((button) => read(button.node))
      };
    },
    forget: () => {
      built = null;
      shown = false;
    }
  };
}
