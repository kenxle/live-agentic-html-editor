/*
 * read-when: A reload with a style preview, or without one, puts the reader in the wrong place.
 */

import type { StyleSwitch } from "../rail/style-switch.ts";
import { dropReadingPlace, lastReloadRestore, restoreViewportAfterReload } from "../review/reload/reading-place.ts";
import { steadyAfterReload } from "../review/reload/steady-page.ts";
import { SETTLE_MS } from "../review/settling.ts";

const ACTS = ["keydown", "pointerdown", "wheel", "touchstart"] as const;
const DRIFT_PX = 1;

function restore(win: Window & typeof globalThis, reviewId: string): void {
  if (!restoreViewportAfterReload(win, reviewId)) return;
  const landing = lastReloadRestore();
  if (landing?.byBlock) steadyAfterReload(win, { text: landing.text, offset: landing.offset, settleMs: SETTLE_MS });
}

function watchReader(win: Window): () => boolean {
  const startedAt = win.scrollY;
  const watching = new AbortController();
  let acted = false;
  const listen = (type: string, hasActed: () => boolean): void => {
    win.addEventListener(type, () => { acted ||= hasActed(); }, { capture: true, passive: true, signal: watching.signal });
  };
  for (const type of ACTS) listen(type, () => true);
  listen("scroll", () => Math.abs(win.scrollY - startedAt) > DRIFT_PX);
  return () => {
    watching.abort();
    return acted;
  };
}

export function putReaderBack(
  win: Window & typeof globalThis,
  reviewId: string,
  styles: Pick<StyleSwitch, "restore">
): void {
  const { landed } = styles.restore();
  if (!landed) {
    restore(win, reviewId);
    return;
  }
  const readerActed = watchReader(win);
  const settled = (): void => {
    if (readerActed()) dropReadingPlace(win);
    else restore(win, reviewId);
  };
  landed.then(settled, settled);
}
