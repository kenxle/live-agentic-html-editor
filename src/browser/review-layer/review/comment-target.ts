/*
 * read-when: A comment carries the wrong quote, heading, subject or label.
 */

import { emptyContext, emptyRegion } from "../../../contract/record.ts";
import type { Context, Region } from "../../../contract/record.ts";
import { descriptorFor, subjectFor } from "../anchoring/describe.ts";
import { headingOf } from "../anchoring/element-readers.ts";
import { mint } from "../anchoring/mint-reference.ts";
import type { PageElement, PageRoot } from "../anchoring/page-element.ts";
import { scopeFor } from "../anchoring/page-tree.ts";
import { withPageReading } from "../anchoring/reading-session.ts";
import { lostFromMint, pinLabel } from "../anchoring/regions.ts";
import { selectionElementOf } from "./selection-region.ts";

export interface CommentTarget {
  readonly range: Range;
  readonly element: Element | null;
  readonly region: Region;
  readonly context: Context;
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "nodeType" in value && "parentNode" in value;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

export function headingTextFor(element: PageElement | null | undefined, page: PageRoot | null | undefined): string | null {
  return element ? headingOf(element, scopeFor(element, page)) : null;
}

export function elementForPick(node: EventTarget | null): Element | null {
  let current: Node | null = isNode(node) ? node : null;
  while (current && !isElement(current)) current = current.parentNode;
  if (!current || !isElement(current)) return null;
  const picked = current;
  let outermostDrawing: Element | null = null;
  for (let element: Element | null = picked; element; element = element.parentElement) {
    if (element.tagName.toLowerCase() === "svg") outermostDrawing = element;
  }
  return outermostDrawing ?? picked;
}

function regionFor(element: Element | null, page: Document): Region {
  if (!element) return emptyRegion();
  const ref = mint({ element, root: page });
  const region = { ...emptyRegion(), ref, lost: lostFromMint(ref) };
  try {
    pinLabel(region, descriptorFor(element, page));
  } catch {
    return { ...region, label: null };
  }
  return region;
}

function contextFor(element: Element | null, region: Region, quote: string, page: Document): Context {
  const ref = region.ref;
  return {
    ...emptyContext(),
    quote: quote || null,
    prefix: ref && "prefix" in ref && typeof ref.prefix === "string" ? ref.prefix : null,
    suffix: ref && "suffix" in ref && typeof ref.suffix === "string" ? ref.suffix : null,
    heading: headingTextFor(element, page)
  };
}

export function targetOfSelection(selection: Selection | null, page: Document): CommentTarget | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const quote = selection.toString().trim();
  if (!quote) return null;
  return withPageReading(page, () => {
    const element = selectionElementOf(range);
    const region = regionFor(element, page);
    return { range, element, region, context: contextFor(element, region, quote, page) };
  });
}

export function placeOfElement(element: Element, page: Document): Pick<CommentTarget, "region" | "context"> {
  return withPageReading(page, () => {
    const region = regionFor(element, page);
    const context: Context = {
      ...contextFor(element, region, element.textContent.trim(), page),
      element: element.tagName,
      subject: subjectFor(element, page)
    };
    return { region, context };
  });
}

export function targetOfElement(element: Element, page: Document): CommentTarget {
  const range = page.createRange();
  range.selectNodeContents(element);
  return { range, element, ...placeOfElement(element, page) };
}
