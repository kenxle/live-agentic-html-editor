/*
 * read-when: A mark on the page is missing, stays, or is refused, or a caller needs a new highlight operation.
 */

import { NAME } from "./highlight-names.ts";
import type { HighlightName } from "./highlight-names.ts";
import type { Scheme } from "./page-scheme.ts";
import { createPageStylesheet } from "./page-stylesheet.ts";
import { createPaintedRanges } from "./painted-ranges.ts";
import type { PaintedRanges } from "./painted-ranges.ts";
import { createPassingMarks } from "./passing-marks.ts";
import type { MarkClock } from "./passing-marks.ts";
import { createSurface } from "./surface.ts";
import type { Surface } from "./surface.ts";
import { refusesWholePaint } from "./whole-paint.ts";

export interface Highlights {
  supported(): boolean;
  ensureStylesheet(): HTMLStyleElement | null;
  setPageRoom(px: number): number;
  pageRoom(): number;
  paint(id: string, range: Range, name?: HighlightName, quote?: string | null): Range | null;
  setActive(id: string, active: false): void;
  clear(id: string): boolean;
  rangeFor(id: string): Range | null;
  paintedIds(): readonly string[];
  emphasize(range: Range, quote?: string | null): Range | null;
  emphasisRange(): Range | null;
  markChanged(key: string, range: Range): boolean;
  changedKeys(): readonly string[];
  surface(): Surface;
  addSurfaceStyle(key: string, cssText: string): HTMLStyleElement | null;
  pageScheme(): Scheme;
  refreshScheme(): Scheme;
  setHidden(next: boolean): boolean;
  isHidden(): boolean;
  teardown(): void;
}

type PageWindow = Window & typeof globalThis;

function isRange(value: unknown): value is Range {
  return typeof value === "object" && value !== null && "cloneRange" in value && typeof value.cloneRange === "function";
}

function hasHighlights(win: PageWindow | null): win is PageWindow {
  return win !== null && "CSS" in win && "highlights" in win.CSS && "Highlight" in win;
}

function paintedIn(win: PageWindow | null): PaintedRanges<Range> {
  if (hasHighlights(win)) return createPaintedRanges<Range>(win.CSS.highlights, () => new win.Highlight());
  return createPaintedRanges<Range>(new Map<string, Set<Range>>(), () => new Set());
}

function clockOf(win: PageWindow | null): MarkClock {
  return {
    setTimeout: (run, ms) => win?.setTimeout(run, ms) ?? 0,
    clearTimeout: (timer) => win?.clearTimeout(timer),
    requestAnimationFrame: (run) => win?.requestAnimationFrame(run) ?? 0,
    cancelAnimationFrame: (frame) => win?.cancelAnimationFrame(frame)
  };
}

export function createHighlights(options?: { readonly document?: Document | null }): Highlights {
  const win = "window" in globalThis ? window : null;
  const doc = options?.document ?? win?.document ?? null;
  const painted = paintedIn(win);
  const passing = createPassingMarks(
    painted,
    clockOf(win),
    () => win?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
  );
  const stylesheet = createPageStylesheet(doc);
  const layer = createSurface(doc, win);

  const supported = (): boolean => doc !== null && hasHighlights(win);

  const paint = (id: string, range: Range, name: HighlightName = NAME.COMMENT, quote?: string | null): Range | null => {
    if (!supported()) {
      throw new Error(
        "highlight: this browser has no CSS Custom Highlight API (CSS.highlights and Highlight). " +
          "Comment highlights need it, and wrapping the range in an element instead is exactly what D8 forbids. " +
          "Current Chrome, Edge, Safari, and Firefox all have it."
      );
    }
    if (!id) throw new TypeError("highlight.paint: an item id is required");
    if (!isRange(range)) throw new TypeError("highlight.paint: a live Range is required");
    if (refusesWholePaint(range, quote)) {
      painted.clear(id);
      return null;
    }
    stylesheet.ensure();
    painted.paint(id, range, name);
    return range;
  };

  return {
    supported,
    ensureStylesheet: stylesheet.ensure,
    setPageRoom: stylesheet.setPageRoom,
    pageRoom: stylesheet.pageRoom,
    paint,
    setActive: (id) => {
      const range = painted.rangeFor(id);
      if (range && painted.nameOf(id) === NAME.ACTIVE) painted.paint(id, range, NAME.COMMENT);
    },
    clear: painted.clear,
    rangeFor: painted.rangeFor,
    paintedIds: painted.ids,
    emphasize: (range, quote) => {
      if (!isRange(range) || !supported()) return null;
      passing.clearEmphasis();
      if (refusesWholePaint(range, quote)) return null;
      stylesheet.ensure();
      passing.emphasize(range);
      return range;
    },
    emphasisRange: passing.emphasisRange,
    markChanged: (key, range) => {
      if (!key || !isRange(range) || !supported()) return false;
      stylesheet.ensure();
      passing.markChanged(key, range);
      return true;
    },
    changedKeys: passing.changedKeys,
    surface: layer.surface,
    addSurfaceStyle: layer.addSurfaceStyle,
    pageScheme: layer.pageScheme,
    refreshScheme: layer.refreshScheme,
    setHidden: (next) => {
      layer.setHidden(next);
      painted.setHidden(next);
      return painted.isHidden();
    },
    isHidden: painted.isHidden,
    teardown: () => {
      passing.removeAll();
      painted.removeAll();
      stylesheet.remove();
      layer.remove();
    }
  };
}

export const shared: Highlights = createHighlights();
