/*
 * read-when: The zoomed copy looks wrong, or something in it can still act.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { imgQualifies, svgQualifies } from "./zoom-rules.ts";
import type { Size } from "./zoom-rules.ts";

export type Picture = HTMLImageElement | SVGSVGElement;
export interface PictureCopy extends Size {
  readonly node: HTMLImageElement | SVGSVGElement;
  readonly kind: "img" | "svg";
  readonly backdrop: string;
}

const PX = /^(\d+(?:\.\d+)?|\.\d+)(px)?$/i;
const RGB = /^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/i;

const tagOf = (element: Element): string => element.tagName.toLowerCase();

const isElement = (node: EventTarget | null): node is Element =>
  node !== null && "nodeType" in node && node.nodeType === 1;

const isSvg = (node: Node): node is SVGSVGElement => "tagName" in node && String(node.tagName).toLowerCase() === "svg";

const isImage = (element: Element): element is HTMLImageElement => tagOf(element) === "img";

function pxOf(svg: Pick<SVGSVGElement, "getAttribute">, name: string): number {
  const found = svg.getAttribute(name)?.trim().match(PX);
  return found ? Number(found[1]) : 0;
}

function viewBoxOf(svg: Pick<SVGSVGElement, "viewBox">): Size | null {
  try {
    const { width, height } = svg.viewBox.baseVal;
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

export function svgOwnSize(
  svg: Pick<SVGSVGElement, "getAttribute" | "viewBox">
): (Size & { readonly viewBox: boolean }) | null {
  const box = viewBoxOf(svg);
  const width = pxOf(svg, "width");
  const height = pxOf(svg, "height");
  if (width > 0 && height > 0) return { width, height, viewBox: box !== null };
  return box === null ? null : { ...box, viewBox: true };
}

export function pictureOf(node: EventTarget | null): Picture | null {
  if (!isElement(node) || isInsideOverlay(node)) return null;
  if (isImage(node)) return node;
  let found: Picture | null = null;
  for (let current: Element | null = node; current !== null; current = current.parentElement) {
    if (isSvg(current)) found = current;
  }
  return found;
}

function isShown(element: Element, win: Window): boolean {
  if (element.getClientRects().length === 0) return false;
  const style = win.getComputedStyle(element);
  return style.visibility !== "hidden" && style.visibility !== "collapse" && Number(style.opacity) !== 0;
}

const isMermaid = (svg: Element): boolean => svg.hasAttribute("aria-roledescription") || svg.closest(".mermaid") !== null;

export function earnsButton(picture: Picture, win: Window): boolean {
  if (!isShown(picture, win)) return false;
  const shown = picture.getBoundingClientRect();
  if (isImage(picture)) {
    return picture.complete && imgQualifies(shown, { width: picture.naturalWidth, height: picture.naturalHeight });
  }
  return svgQualifies(shown, svgOwnSize(picture), isMermaid(picture));
}

export function onlyPictureIn(node: Element, win: Window): Picture | null {
  let found: Picture | null = null;
  for (const inside of node.querySelectorAll("img, svg")) {
    const picture = pictureOf(inside);
    if (picture === null || picture === found || !earnsButton(picture, win)) continue;
    if (found !== null) return null;
    found = picture;
  }
  return found;
}

function backdropOf(picture: Element, win: Window): string {
  for (let current: Element | null = picture; current !== null; current = current.parentElement) {
    const color = win.getComputedStyle(current).backgroundColor;
    const found = color.replace(/\s+/g, "").match(RGB);
    if (found && (found[4] === undefined || Number(found[4]) >= 0.5)) return color;
  }
  return "#ffffff";
}

function strip(svg: SVGSVGElement): void {
  for (const element of [svg, ...svg.querySelectorAll("*")]) {
    for (const { name } of Array.from(element.attributes)) {
      const lower = name.toLowerCase();
      if (lower === "href" || lower === "xlink:href" || lower.startsWith("on")) element.removeAttribute(name);
    }
  }
}

function imageCopy(source: HTMLImageElement, win: Window): PictureCopy {
  const node = source.ownerDocument.createElement("img");
  node.src = source.currentSrc || source.src;
  node.alt = source.alt;
  node.draggable = false;
  return {
    node,
    kind: "img",
    width: source.naturalWidth,
    height: source.naturalHeight,
    backdrop: backdropOf(source, win)
  };
}

function drawingCopy(source: SVGSVGElement, win: Window): PictureCopy | null {
  const node = source.cloneNode(true);
  if (!isSvg(node)) return null;
  const own = svgOwnSize(source);
  const { width, height } = own ?? source.getBoundingClientRect();
  strip(node);
  if (!own?.viewBox) node.setAttribute("viewBox", "0 0 " + String(width) + " " + String(height));
  node.setAttribute("width", "100%");
  node.setAttribute("height", "100%");
  node.style.maxWidth = "none";
  node.style.maxHeight = "none";
  const inherited = win.getComputedStyle(source);
  node.style.color = inherited.color;
  node.style.fontFamily = inherited.fontFamily;
  return { node, kind: "svg", width, height, backdrop: backdropOf(source, win) };
}

export function copyOf(picture: Picture, win: Window): PictureCopy | null {
  const copy = isImage(picture) ? imageCopy(picture, win) : drawingCopy(picture, win);
  return copy !== null && copy.width > 0 && copy.height > 0 ? copy : null;
}
