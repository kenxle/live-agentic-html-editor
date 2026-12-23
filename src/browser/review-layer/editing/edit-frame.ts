/*
 * read-when: The frame does not follow its block, or an open edit costs work while idle.
 */

import { markChrome } from "../../../contract/markers.ts";
import { RAIL_ALLOWANCE_PROP } from "../protection/surface-names.ts";
import type { Edges } from "../review/box-place.ts";
import { BAR_ROOM, FRAME_PAD, barSpotFor, scrollToReveal } from "./bar-place.ts";
import type { EditBar, PixelRect } from "./edit-bar.ts";
import { FRAME_CLASS } from "./edit-styles.ts";
import { caretLine, textBottomAbove, textTopBelow } from "./nearby-text.ts";
import type { PageRoom } from "./page-room.ts";

export interface FrameSubject {
  readonly elements: readonly Element[];
  readonly caret: Range | null;
}
export interface EditFrame {
  show: () => void;
  hide: () => void;
  changed: (options?: { readonly reveal: boolean }) => void;
  rect: () => PixelRect | null;
  forget: () => void;
}

const STATE_BAR_TOP = "12px";
const SIDE_MARGIN = 8;

interface Extent extends Edges {
  readonly list: readonly Element[];
  readonly members: ReadonlySet<Node>;
  readonly first: Edges;
  readonly last: Edges;
  readonly isStacked: boolean;
}
interface Watch {
  readonly elements: readonly Element[];
  readonly boxes: readonly Edges[];
  readonly hostStyle: string | null;
}

export function railRoom(surface: () => ShadowRoot | null, view: Window): number {
  const host = surface()?.host;
  if (!host) return 0;
  const room = parseFloat(view.getComputedStyle(host).getPropertyValue(RAIL_ALLOWANCE_PROP));
  return Number.isFinite(room) && room > 0 ? room : 0;
}

function isSameBox(one: Edges, other: Edges): boolean {
  return one.top === other.top && one.left === other.left && one.right === other.right && one.bottom === other.bottom;
}

function extentStands(kept: Extent, list: readonly Element[], first: Edges, last: Edges): boolean {
  if (!kept.isStacked || kept.list.length !== list.length) return false;
  if (kept.first.left !== first.left || kept.first.right !== first.right) return false;
  if (kept.last.left !== last.left || kept.last.right !== last.right) return false;
  return kept.list.every((element, at) => element === list[at]);
}

function measureExtent(list: readonly Element[], first: Edges, last: Edges): Extent {
  const boxes = [first, last, ...list.slice(1, -1).map((element) => element.getBoundingClientRect())];
  const top = Math.min(...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return {
    list,
    members: new Set<Node>(list),
    first,
    last,
    top,
    bottom,
    left: Math.min(...boxes.map((box) => box.left)),
    right: Math.max(...boxes.map((box) => box.right)),
    isStacked: top === first.top && bottom === last.bottom
  };
}

function memberHolding(members: ReadonlySet<Node>, from: Node | null): Element | null {
  for (let node = from; node; node = node.parentNode) {
    if (members.has(node) && node instanceof Element) return node;
  }
  return null;
}

export function createEditFrame(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
  readonly bar: EditBar;
  readonly room: PageRoom;
  readonly subject: () => FrameSubject | null;
  readonly placed: () => void;
}): EditFrame {
  const { document: page, window: view, surface, bar, room, subject, placed } = options;
  const node = page.createElement("div");
  node.className = FRAME_CLASS;
  node.style.display = "none";
  markChrome(node);

  let loop: number | null = null;
  let isShown = false;
  let isDirty = false;
  let isRevealing = false;
  let watch: Watch | null = null;
  let extent: Extent | null = null;

  const attach = (): void => {
    const root = surface();
    if (!root) return;
    if (node.getRootNode() !== root) root.append(node);
    if (bar.node.getRootNode() !== root) root.append(bar.node);
  };
  const hostStyle = (): string | null => surface()?.host.getAttribute("style") ?? null;
  const watched = (elements: readonly Element[]): void => {
    watch = { elements, boxes: elements.map((element) => element.getBoundingClientRect()), hostStyle: hostStyle() };
  };
  const hasMoved = (): boolean => {
    if (!watch) return false;
    if (node.getRootNode() !== surface() || hostStyle() !== watch.hostStyle) return true;
    const { elements, boxes } = watch;
    return elements.some((element, at) => {
      const box = boxes[at];
      return !box || !isSameBox(element.getBoundingClientRect(), box);
    });
  };

  const barHeight = (): number => bar.node.getBoundingClientRect().height || BAR_ROOM;
  const fitBar = (left: number): void => {
    bar.fit(view.innerWidth - left - SIDE_MARGIN - railRoom(surface, view));
  };

  const placeStateBar = (): void => {
    const main = page.querySelector("main") ?? page.body;
    const left = Math.round(Math.max(SIDE_MARGIN, main.getBoundingClientRect().left));
    node.style.display = "none";
    bar.node.style.top = STATE_BAR_TOP;
    bar.node.style.bottom = "auto";
    bar.node.style.left = String(left) + "px";
    fitBar(left);
    watched([main]);
  };

  const reveal = (caret: Range | null): void => {
    const line = caretLine(caret, view);
    if (!line) return;
    const by = scrollToReveal(line, view.innerHeight, barHeight());
    if (by) view.scrollTo({ left: view.scrollX, top: view.scrollY + by, behavior: "instant" });
  };

  const unionOf = (list: readonly Element[], first: Element, last: Element, caret: Range | null): Edges => {
    const firstBox = first.getBoundingClientRect();
    const lastBox = last.getBoundingClientRect();
    if (!extent || !extentStands(extent, list, firstBox, lastBox)) extent = measureExtent(list, firstBox, lastBox);
    if (!extent.isStacked) return extent;
    const typedIn = caret ? memberHolding(extent.members, caret.startContainer) : null;
    const own = typedIn ? typedIn.getBoundingClientRect() : firstBox;
    return { top: firstBox.top, bottom: lastBox.bottom, left: Math.min(extent.left, own.left), right: Math.max(extent.right, own.right) };
  };

  const placeAround = ({ elements, caret }: FrameSubject): void => {
    room.keep();
    if (isRevealing) {
      isRevealing = false;
      reveal(caret);
    }
    const list = elements.filter((element) => element.isConnected);
    const first = list[0];
    const last = list[list.length - 1];
    const ends = [elements[0], elements[elements.length - 1]].filter((element) => element !== undefined);
    if (!first || !last) {
      node.style.display = "none";
      watched(ends);
      return;
    }
    const box = unionOf(list, first, last, caret);
    const frame: Edges = {
      top: box.top - FRAME_PAD,
      right: box.right + FRAME_PAD,
      bottom: box.bottom + FRAME_PAD,
      left: box.left - FRAME_PAD
    };
    node.style.display = "block";
    node.style.top = String(frame.top) + "px";
    node.style.left = String(frame.left) + "px";
    node.style.width = String(frame.right - frame.left) + "px";
    node.style.height = String(frame.bottom - frame.top) + "px";
    const spot = barSpotFor({
      viewport: { width: view.innerWidth, height: view.innerHeight },
      frame,
      barHeight: barHeight(),
      textAbove: textBottomAbove(first, frame.top),
      textBelow: textTopBelow(last, frame.bottom),
      caretLine: caretLine(caret, view)
    });
    bar.node.style.left = String(spot.left) + "px";
    bar.node.style.top = spot.top === null ? "auto" : String(spot.top) + "px";
    bar.node.style.bottom = spot.bottom === null ? "auto" : String(spot.bottom) + "px";
    bar.node.setAttribute("data-lahe-bar-side", spot.side);
    fitBar(spot.left);
    watched(first === last ? [first] : [first, last]);
  };

  const place = (): void => {
    isDirty = false;
    attach();
    const got = subject();
    if (got) placeAround(got);
    else placeStateBar();
    placed();
  };

  const tick = (): void => {
    loop = isShown ? view.requestAnimationFrame(tick) : null;
    if (isShown && (isDirty || hasMoved())) place();
  };

  const hide = (): void => {
    isShown = false;
    isRevealing = false;
    watch = null;
    extent = null;
    node.style.display = "none";
    bar.closeMenu(false);
    bar.hide();
    room.release();
    const waiting = loop;
    loop = null;
    if (waiting !== null) view.cancelAnimationFrame(waiting);
  };

  return {
    show: () => {
      isShown = true;
      loop ??= view.requestAnimationFrame(tick);
      place();
    },
    hide,
    changed: (request) => {
      isDirty = true;
      if (request?.reveal) isRevealing = true;
    },
    rect: () => {
      if (!node.isConnected || node.style.display === "none") return null;
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    },
    forget: () => {
      hide();
      node.remove();
      bar.node.remove();
    }
  };
}
