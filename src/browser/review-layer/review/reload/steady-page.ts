/*
 * read-when: The page jumps or stays hidden after a reload.
 */

import type { ListenerOptions } from "../../listeners.ts";
import { blockCandidates } from "./block-scan.ts";
import { findUniqueBlock, giveScrollingBack } from "./reading-place.ts";
import type { PlacedElement, ScrollingWindow } from "./reading-place.ts";

export const STEADY_HIDE_MS = 300;
export const STEADY_FADE_MS = 120;
export const STEADY_DRIFT_PX = 2;
export const STEADY_SETTLE_MS = 2000;

export interface SteadyState {
  readonly corrections: number;
  readonly revealed: boolean;
  readonly stopped: boolean;
  readonly hidden: boolean;
  readonly reduced: boolean;
}

export interface SteadyPage {
  correct(): boolean;
  reveal(): boolean;
  stop(): boolean;
  state(): SteadyState;
}

export interface SteadyRoot {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface SteadyWindow<E extends PlacedElement> extends Omit<ScrollingWindow<E>, "document" | "addEventListener"> {
  readonly document?:
    | (NonNullable<ScrollingWindow<E>["document"]> & {
        readonly documentElement?: SteadyRoot | null | undefined;
        readonly fonts?: { readonly ready?: PromiseLike<unknown> | undefined } | undefined;
      })
    | null
    | undefined;
  readonly scrollX: number;
  matchMedia?(query: string): { readonly matches: boolean };
  requestAnimationFrame?(run: () => void): unknown;
  addEventListener?(type: string, run: () => void, options: ListenerOptions): void;
  removeEventListener?(type: string, run: () => void, options: ListenerOptions): void;
}

let last: SteadyPage | null = null;

export function lastSteady(): SteadyPage | null {
  return last;
}

function prefersReducedMotion<E extends PlacedElement>(win: SteadyWindow<E>): boolean {
  try {
    return win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

export function steadyAfterReload<E extends PlacedElement = Element>(
  win: SteadyWindow<E>,
  place: { readonly text: string; readonly offset: number; readonly settleMs?: number | undefined }
): SteadyPage {
  const doc = win.document;
  const root = doc?.documentElement;
  const settleMs = place.settleMs !== undefined && place.settleMs > 0 ? place.settleMs : STEADY_SETTLE_MS;
  const reduced = prefersReducedMotion(win);
  const unbinders: (() => void)[] = [];
  let expectedY = win.scrollY;
  let previousStyle: string | null = null;
  let hidden = false;
  let revealed = false;
  let stopped = false;
  let corrections = 0;

  function later(run: () => void, ms: number): void {
    win.setTimeout?.(run, ms);
  }

  function styled(added: string): string {
    return (previousStyle ? previousStyle + ";" : "") + added;
  }

  function hide(): void {
    if (!root || reduced) return;
    try {
      previousStyle = root.getAttribute("style");
      root.setAttribute("style", styled("opacity:0"));
      hidden = true;
    } finally {
      later(reveal, STEADY_HIDE_MS);
    }
  }

  function restoreStyle(): void {
    if (previousStyle === null) root?.removeAttribute("style");
    else root?.setAttribute("style", previousStyle);
  }

  function reveal(): boolean {
    if (revealed) return false;
    revealed = true;
    if (!hidden || !root) return true;
    root.setAttribute("style", styled("opacity:1;transition:opacity " + String(STEADY_FADE_MS) + "ms linear"));
    later(restoreStyle, STEADY_FADE_MS + 20);
    return true;
  }

  function correct(): boolean {
    if (stopped || !doc) return false;
    let moved = false;
    try {
      const el = findUniqueBlock(blockCandidates(doc), place.text);
      const delta = el === null ? 0 : el.getBoundingClientRect().top - place.offset;
      if (Math.abs(delta) > STEADY_DRIFT_PX && win.scrollTo) {
        expectedY = Math.max(0, Math.round(win.scrollY + delta));
        win.scrollTo({ left: win.scrollX, top: expectedY, behavior: "instant" });
        corrections += 1;
        moved = true;
      }
    } catch {
      return false;
    } finally {
      reveal();
    }
    return moved;
  }

  function stop(): boolean {
    if (stopped) return false;
    stopped = true;
    for (const unbind of unbinders.splice(0)) {
      try {
        unbind();
      } catch {
        continue;
      }
    }
    giveScrollingBack(win);
    reveal();
    return true;
  }

  function bind(type: string, run: () => void, options: ListenerOptions): void {
    if (!win.addEventListener) return;
    win.addEventListener(type, run, options);
    unbinders.push(() => win.removeEventListener?.(type, run, options));
  }

  function onScroll(): void {
    if (Math.abs(win.scrollY - expectedY) > 1) stop();
  }

  function onReader(): void {
    stop();
  }

  const onFrame = (): void => {
    correct();
  };

  function whenFontsReady(): void {
    try {
      doc?.fonts?.ready?.then(onFrame, () => undefined);
    } catch {
      return;
    }
  }

  if (place.text === "") {
    revealed = true;
  } else {
    hide();
    bind("scroll", onScroll, { passive: true });
    bind("keydown", onReader, true);
    bind("pointerdown", onReader, true);
    bind("wheel", onReader, { passive: true });
    bind("touchstart", onReader, { passive: true });
    if (win.requestAnimationFrame) win.requestAnimationFrame(onFrame);
    else later(onFrame, 0);
    if (doc && doc.readyState !== "complete") bind("load", onFrame, { once: true });
    whenFontsReady();
    later(() => {
      correct();
      stop();
    }, settleMs + 50);
  }

  last = {
    correct,
    reveal,
    stop,
    state: () => ({ corrections, revealed, stopped, hidden, reduced })
  };
  return last;
}
