/*
 * read-when: Changing how wide the rail may be.
 */

export const RAIL_MIN_WIDTH = 280;
export const RAIL_MAX_FRACTION = 0.7;
export const RAIL_MAX_MARGIN = 48;
export const RAIL_EDGE_GAP = 16;

const DEFAULT_MIN = 320;
const DEFAULT_VW = 26;
const DEFAULT_MAX = 392;

export const RAIL_DEFAULT_CSS_WIDTH: string =
  "clamp(" + String(DEFAULT_MIN) + "px," + String(DEFAULT_VW) + "vw," + String(DEFAULT_MAX) + "px)";

export function clampRailWidth(width: unknown, viewportWidth?: number | null): number | null {
  const want = Number(width);
  if (!Number.isFinite(want) || want <= 0) return null;
  const view = viewportWidth ?? 0;
  const floored = Math.max(RAIL_MIN_WIDTH, want);
  if (!Number.isFinite(view) || view <= 0) return Math.round(floored);
  const max = Math.max(RAIL_MIN_WIDTH, Math.min(view * RAIL_MAX_FRACTION, view - RAIL_MAX_MARGIN));
  return Math.round(Math.min(floored, max));
}

export function defaultRailWidth(viewportWidth: number | null): number {
  if (viewportWidth === null || !Number.isFinite(viewportWidth) || viewportWidth <= 0) return DEFAULT_MAX;
  return Math.min(DEFAULT_MAX, Math.max(DEFAULT_MIN, (viewportWidth * DEFAULT_VW) / 100));
}
