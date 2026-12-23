/*
 * read-when: A comment is painted over too much, too little or not at all after a reload.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import type { Item } from "../../../contract/record.ts";
import type { PageElement } from "../anchoring/page-element.ts";
import type { PageReading } from "../anchoring/page-reading.ts";
import { isSkipped, scopeFor } from "../anchoring/page-tree.ts";
import { pageReadingOf } from "../anchoring/reading-session.ts";
import { PROBE } from "../anchoring/reference.ts";
import { collapseForMatch, paintableSize, rawIndexOfCollapsed, soleIndexOf, tailBegins } from "./quote-text.ts";

interface Segment {
  readonly node: Text;
  readonly start: number;
}
interface Scan {
  readonly raw: string;
  readonly text: string;
  readonly segments: readonly Segment[];
}

const scansByReading = new WeakMap<PageReading, Map<Element, Scan>>();

function isTextNode(node: Node): node is Text {
  return node.nodeType === 3;
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

function read(element: Element): Scan {
  const segments: Segment[] = [];
  let raw = "";
  const collect = (node: Element): void => {
    for (const kid of node.childNodes) {
      if (isTextNode(kid)) {
        if (!kid.data) continue;
        segments.push({ node: kid, start: raw.length });
        raw += kid.data;
      } else if (isElementNode(kid) && !isSkipped(kid)) {
        collect(kid);
      }
    }
  };
  collect(element);
  return { raw, text: collapseForMatch(raw), segments };
}

function scanOf(scans: Map<Element, Scan>, element: Element): Scan {
  const known = scans.get(element);
  if (known) return known;
  const made = read(element);
  scans.set(element, made);
  return made;
}

function placeAt(scan: Scan, rawIndex: number): { node: Text; offset: number } | null {
  let low = 0;
  let high = scan.segments.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = scan.segments[middle];
    if (!segment) return null;
    if (rawIndex < segment.start) high = middle - 1;
    else if (rawIndex >= segment.start + segment.node.data.length) low = middle + 1;
    else return { node: segment.node, offset: rawIndex - segment.start };
  }
  return null;
}

function rangeOver(scan: Scan, start: number, length: number, page: Document): Range | null {
  const first = placeAt(scan, rawIndexOfCollapsed(scan.raw, start));
  const last = placeAt(scan, rawIndexOfCollapsed(scan.raw, start + length - 1));
  if (!first || !last) return null;
  const range = page.createRange();
  try {
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
  } catch {
    return null;
  }
  return range;
}

function wholeContentsOf(element: Element, page: Document): Range {
  const range = page.createRange();
  range.selectNodeContents(element);
  return range;
}

function runningOnFrom(
  scans: Map<Element, Scan>,
  element: Element,
  scope: PageElement,
  quote: string,
  page: Document
): Range | null {
  if (!tailBegins(scanOf(scans, element).text, quote)) return null;
  let node = element.parentElement;
  while (node) {
    const scan = scanOf(scans, node);
    const first = scan.text.indexOf(quote);
    if (first !== -1) {
      if (scan.text.indexOf(quote, first + 1) !== -1) return null;
      const range = rangeOver(scan, first, quote.length, page);
      return range && element.contains(range.startContainer) ? range : null;
    }
    if (node === scope) return null;
    node = node.parentElement;
  }
  return null;
}

export function repaintRange(element: Element, item: Pick<Item, "region" | "context">, page: Document): Range | null {
  const ref: unknown = item.region.ref;
  if (!isJsonObject(ref)) return null;
  if (ref["probe_kind"] === PROBE.ELEMENT) return wholeContentsOf(element, page);
  const scope = scopeFor(element, page);
  const reading = pageReadingOf(scope);
  let scans = scansByReading.get(reading);
  if (!scans) {
    scans = new Map();
    scansByReading.set(reading, scans);
  }
  const scan = scanOf(scans, element);
  const quote = collapseForMatch(item.context.quote);
  if (quote) {
    const at = soleIndexOf(scan.text, quote);
    const narrowed = at === -1 ? null : rangeOver(scan, at, quote.length, page);
    if (narrowed) return narrowed;
    const spanning = runningOnFrom(scans, element, scope, quote, page);
    if (spanning) return spanning;
  }
  const saved = ref["probe"];
  return paintableSize(typeof saved === "string" ? saved : null, scan.text) ? wholeContentsOf(element, page) : null;
}
