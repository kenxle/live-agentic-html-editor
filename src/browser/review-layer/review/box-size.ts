/*
 * read-when: The comment box jumps, grows wrongly or leaves the window.
 */

export const BOX_WIDTH = 288 as const;
export const INPUT_MIN_HEIGHT = 66 as const;
export const BOX_MAX_VIEWPORT_SHARE = 0.4 as const;
export const BOX_WIDTH_CAP = 480 as const;
export const BOX_EDGE = 16 as const;
export const SHRINK_BAND = 24 as const;
const WIDTH_STEP = 24;

export interface Viewport {
  readonly width: number;
  readonly height: number;
}
export interface Corner {
  readonly top: number;
  readonly left: number;
}
export interface BoxMeasure {
  readonly contentHeight: number;
  readonly restHeight: number;
  readonly lineHeight: number;
  readonly chromeHeight: number;
  readonly heldLines: number;
  readonly heldHeight: number;
  readonly mayShrink: boolean;
  readonly corner: Corner;
  readonly viewport: Viewport;
}
export interface BoxSize extends Corner {
  readonly width: number;
  readonly inputHeight: number;
  readonly lines: number;
  readonly capped: boolean;
}

function clamp(value: number, low: number, high: number): number {
  if (high < low) return low;
  return Math.min(Math.max(value, low), high);
}

function onScreen(corner: Corner, box: Viewport, viewport: Viewport): Corner {
  return {
    top: clamp(corner.top, BOX_EDGE, viewport.height - BOX_EDGE - box.height),
    left: clamp(corner.left, BOX_EDGE, viewport.width - BOX_EDGE - box.width)
  };
}

function linesFor(wanted: number, rest: number, measure: BoxMeasure): number {
  const lines = 1 + Math.max(0, Math.ceil((wanted - rest) / measure.lineHeight));
  if (lines >= measure.heldLines) return lines;
  const wonAt = rest + (measure.heldLines - 2) * measure.lineHeight;
  const band = Math.max(measure.lineHeight, SHRINK_BAND);
  return !measure.mayShrink || wanted > wonAt - band ? measure.heldLines : lines;
}

export function sizeFor(measure: BoxMeasure): BoxSize {
  const { viewport, chromeHeight } = measure;
  const rest = Math.max(INPUT_MIN_HEIGHT, measure.restHeight);
  const inputCap = Math.max(rest, Math.round(viewport.height * BOX_MAX_VIEWPORT_SHARE) - chromeHeight);
  const wanted = measure.contentHeight > 0 ? Math.ceil(measure.contentHeight) : rest;
  const fitted = clamp(wanted, rest, inputCap);
  const inputHeight = measure.mayShrink ? fitted : clamp(Math.max(fitted, measure.heldHeight), rest, inputCap);
  const lines = linesFor(wanted, rest, measure);
  const widest = Math.min(Math.round(BOX_WIDTH * 1.5), BOX_WIDTH_CAP, Math.max(BOX_WIDTH, viewport.width - BOX_EDGE * 2));
  const width = clamp(BOX_WIDTH + WIDTH_STEP * (lines - 1), BOX_WIDTH, widest);
  const corner = onScreen(measure.corner, { width, height: inputHeight + chromeHeight }, viewport);
  return { ...corner, width, inputHeight, lines, capped: wanted > inputCap };
}

export function dragTo(corner: Corner, box: Viewport, viewport: Viewport): Corner {
  return onScreen(corner, box, viewport);
}
