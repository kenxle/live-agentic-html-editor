/*
 * read-when: A picture gets a magnifier it should not, or none; or changing how far the zoom goes.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface View {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}
export interface Spot {
  readonly left: number;
  readonly top: number;
}

export const MARGIN = 48 as const;
export const MIN_SCALE = 0.1 as const;
export const MAX_SCALE = 20 as const;
export const KEY_ZOOM = 1.25 as const;
export const PAN_STEP = 48 as const;
export const BUTTON_SIZE = 30 as const;

const SVG_MIN_SIDE = 120;
const IMG_MIN_LONG = 300;
const MIN_SIDE = 40;
const BUTTON_INSET = 8;
const WHEEL_RATE = 0.002;
const PINCH_RATE = 0.01;
const LINE_PX = 16;
const PAGE_PX = 800;

const tooSmall = (shown: Size): boolean => shown.width < MIN_SIDE || shown.height < MIN_SIDE;

const isShrunk = (shown: Size, own: Size): boolean => shown.width < own.width - 1 || shown.height < own.height - 1;

export function svgQualifies(shown: Size, own: Size | null, mermaid: boolean): boolean {
  if (tooSmall(shown)) return false;
  if (Math.min(shown.width, shown.height) >= SVG_MIN_SIDE || mermaid) return true;
  if (Math.max(shown.width, shown.height) < IMG_MIN_LONG) return false;
  return own !== null && isShrunk(shown, own);
}

export function imgQualifies(shown: Size, natural: Size): boolean {
  if (!(natural.width > 0) || !(natural.height > 0) || tooSmall(shown)) return false;
  return isShrunk(shown, natural) || Math.max(shown.width, shown.height) >= IMG_MIN_LONG;
}

export function buttonSpot(
  picture: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  window: Size,
  railLeft: number | null
): Spot | null {
  const right = Math.min(picture.right, window.width, railLeft ?? window.width);
  const left = Math.max(picture.left, 0);
  const top = Math.max(picture.top, 0);
  const bottom = Math.min(picture.bottom, window.height);
  const need = BUTTON_SIZE + 2 * BUTTON_INSET;
  if (right - left < need || bottom - top < need) return null;
  return { left: right - BUTTON_INSET - BUTTON_SIZE, top: top + BUTTON_INSET };
}

function clampScale(scale: number): number {
  if (!(scale > MIN_SCALE)) return MIN_SCALE;
  return Math.min(scale, MAX_SCALE);
}

export function fitView(window: Size, picture: Size): View {
  const scale = clampScale(
    Math.min((window.width - 2 * MARGIN) / picture.width, (window.height - 2 * MARGIN) / picture.height)
  );
  return { scale, x: (window.width - picture.width * scale) / 2, y: (window.height - picture.height * scale) / 2 };
}

export function zoomAbout(view: View, scale: number, x: number, y: number): View {
  const next = clampScale(scale);
  const ratio = next / view.scale;
  return { scale: next, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio };
}

export function wheelFactor(event: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">, pageHeight: number): number {
  const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? pageHeight || PAGE_PX : 1;
  return Math.exp(-event.deltaY * unit * (event.ctrlKey ? PINCH_RATE : WHEEL_RATE));
}

export function percentLabel(scale: number): string {
  return String(Math.round(scale * 100)) + "%";
}
