/*
 * read-when: A reload lands in the wrong place.
 */

import { blockCandidates } from "./block-scan.ts";
import type { PageBlock, ScanDocument, ScanElement } from "./block-scan.ts";
import { createTabMemory } from "./tab-memory.ts";
import type { TabWindow } from "./tab-memory.ts";

export const VIEWPORT_MARKER_KEY = "lahe.viewport.v1";
export const VIEWPORT_MARKER_VERSION = 1;

const MANUAL_SCROLLING_LIMIT_MS = 2500;

export interface ReadingPlace {
  readonly x: number;
  readonly y: number;
  readonly block: { readonly text: string; readonly offset: number } | null;
}

export type Landing =
  | { readonly byBlock: true; readonly text: string; readonly offset: number }
  | { readonly byBlock: false; readonly text: null; readonly offset: null };

export interface PlacedElement extends ScanElement {
  getBoundingClientRect(): {
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface ScrollingWindow<E extends PlacedElement> extends TabWindow {
  readonly document?: (ScanDocument<E> & { readonly readyState?: string | undefined }) | null | undefined;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly innerHeight?: number | undefined;
  readonly history?: { scrollRestoration: "auto" | "manual" } | undefined;
  scrollTo?(target: { readonly left: number; readonly top: number; readonly behavior: "instant" }): void;
  addEventListener?(type: string, run: () => void, options: { readonly once: boolean }): void;
  setTimeout?(run: () => void, ms: number): unknown;
}

interface StoredPlace {
  readonly x: number;
  readonly y: number;
  readonly blockText?: string;
  readonly blockOffset?: number;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const marker = createTabMemory<StoredPlace>({
  key: VIEWPORT_MARKER_KEY,
  version: VIEWPORT_MARKER_VERSION,
  parse: (stored) => {
    const x = finite(stored["x"]);
    const y = finite(stored["y"]);
    if (x === null || y === null) return null;
    const blockText = stored["blockText"];
    const blockOffset = finite(stored["blockOffset"]);
    return typeof blockText === "string" && blockOffset !== null ? { x, y, blockText, blockOffset } : { x, y };
  }
});

let lastLanding: Landing | null = null;

export function lastReloadRestore(): Landing | null {
  return lastLanding;
}

function setScrollRestoration<E extends PlacedElement>(win: ScrollingWindow<E>, mode: "auto" | "manual"): boolean {
  try {
    if (!win.history || !("scrollRestoration" in win.history)) return false;
    win.history.scrollRestoration = mode;
    return win.history.scrollRestoration === mode;
  } catch {
    return false;
  }
}

export function giveScrollingBack<E extends PlacedElement = Element>(win: ScrollingWindow<E>): void {
  try {
    if (win.addEventListener && win.document && win.document.readyState !== "complete") {
      win.addEventListener("pageshow", () => setScrollRestoration(win, "auto"), { once: true });
      return;
    }
  } catch {
    setScrollRestoration(win, "auto");
    return;
  }
  setScrollRestoration(win, "auto");
}

export function dropReadingPlace<E extends PlacedElement = Element>(win: ScrollingWindow<E>): void {
  marker.forget(win);
  giveScrollingBack(win);
}

export function topBlockAnchor<E extends PlacedElement = Element>(
  win: ScrollingWindow<E>,
  blocks: readonly PageBlock<E>[]
): ReadingPlace["block"] {
  const height = win.innerHeight;
  if (height === undefined) return null;
  for (const block of blocks) {
    const rect = block.el.getBoundingClientRect();
    if ((rect.width === 0 && rect.height === 0) || rect.bottom <= 0 || rect.top >= height) continue;
    return { text: block.text, offset: rect.top };
  }
  return null;
}

export function findUniqueBlock<E = Element>(blocks: readonly PageBlock<E>[], text: string): E | null {
  if (text === "") return null;
  const found = blocks.filter((block) => block.text === text);
  return found.length === 1 ? (found[0]?.el ?? null) : null;
}

function visibleBlock<E extends PlacedElement>(
  win: ScrollingWindow<E>,
  blocks: readonly PageBlock<E>[] | undefined
): ReadingPlace["block"] {
  try {
    return topBlockAnchor(win, blocks ?? blockCandidates(win.document));
  } catch {
    return null;
  }
}

export function saveViewportForReload<E extends PlacedElement = Element>(
  win: ScrollingWindow<E>,
  review: string,
  blocks?: readonly PageBlock<E>[]
): boolean {
  if (!win.location || review === "") return false;
  if (win.location.hash !== "") {
    marker.forget(win);
    setScrollRestoration(win, "auto");
    return false;
  }
  const x = finite(win.scrollX);
  const y = finite(win.scrollY);
  if (x === null || y === null) return false;
  const top = visibleBlock(win, blocks);
  const block =
    top !== null && Number.isFinite(top.offset) ? { blockText: top.text, blockOffset: Math.round(top.offset) } : {};
  if (!marker.save(win, review, { x, y, ...block })) return false;
  if (setScrollRestoration(win, "manual")) return true;
  marker.forget(win);
  setScrollRestoration(win, "auto");
  return false;
}

function land<E extends PlacedElement>(win: ScrollingWindow<E>, place: StoredPlace): Landing {
  const { blockText: text, blockOffset: offset } = place;
  if (text !== undefined && offset !== undefined) {
    const el = findUniqueBlock(blockCandidates(win.document), text);
    const top = el === null ? NaN : win.scrollY + el.getBoundingClientRect().top - offset;
    if (Number.isFinite(top)) {
      win.scrollTo?.({ left: place.x, top: Math.max(0, Math.round(top)), behavior: "instant" });
      return { byBlock: true, text, offset };
    }
  }
  win.scrollTo?.({ left: place.x, top: place.y, behavior: "instant" });
  return { byBlock: false, text: null, offset: null };
}

export function restoreViewportAfterReload<E extends PlacedElement = Element>(
  win: ScrollingWindow<E>,
  review: string
): boolean {
  if (!win.location || review === "") return false;
  const marked = marker.has(win);
  const place = marker.take(win, review);
  if (!marked) return false;
  if (place === null || win.location.hash !== "" || !setScrollRestoration(win, "manual")) {
    setScrollRestoration(win, "auto");
    return false;
  }
  let held = false;
  try {
    if (!win.scrollTo) return false;
    lastLanding = land(win, place);
    held = lastLanding.byBlock;
    return true;
  } catch {
    return false;
  } finally {
    if (held) win.setTimeout?.(() => { giveScrollingBack(win); }, MANUAL_SCROLLING_LIMIT_MS);
    else giveScrollingBack(win);
  }
}
