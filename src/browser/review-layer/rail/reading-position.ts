/*
 * read-when: The page jumps when the style changes.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import type { ReadingPositions } from "./style-preview.ts";

export interface ReadingPosition {
  readonly el: Element;
  readonly offset: number;
}

const FINE_BLOCKS = "tr,li,p,h1,h2,h3,h4,h5,h6,dt,dd,pre,blockquote,figcaption,figure,img";
const PROBE_YS = [2, 12, 24, 40, 64, 96, 140, 200];
const PROBE_XS = [0.25, 0.4, 0.15];

export function createReadingPositions(win: Window, blocks: () => readonly Element[]): ReadingPositions<ReadingPosition> {
  const doc = win.document;

  function isPinned(el: Element): boolean {
    for (let node: Element | null = el; node && node !== doc.body; node = node.parentElement) {
      const { position } = win.getComputedStyle(node);
      if (position === "sticky" || position === "fixed") return true;
    }
    return false;
  }

  function anchorAt(el: Element | null): ReadingPosition | null {
    if (!el || isInsideOverlay(el)) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    if (rect.bottom <= 0 || rect.top >= win.innerHeight || isPinned(el)) return null;
    return { el, offset: rect.top };
  }

  function probeTop(): ReadingPosition | null {
    for (const y of PROBE_YS) {
      for (const x of PROBE_XS) {
        for (const hit of doc.elementsFromPoint(Math.round(win.innerWidth * x), y)) {
          const anchor = anchorAt(hit.closest(FINE_BLOCKS));
          if (anchor) return anchor;
        }
      }
    }
    return null;
  }

  return {
    capture: () => {
      const probed = probeTop();
      if (probed) return probed;
      for (const block of blocks()) {
        const anchor = anchorAt(block);
        if (anchor) return anchor;
      }
      return null;
    },
    restore: (position) => {
      if (!position?.el.isConnected) return;
      const delta = position.el.getBoundingClientRect().top - position.offset;
      if (!Number.isFinite(delta) || Math.abs(delta) < 1) return;
      win.scrollTo({ left: win.scrollX, top: Math.max(0, Math.round(win.scrollY + delta)), behavior: "instant" });
    }
  };
}
