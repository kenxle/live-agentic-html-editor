/*
 * read-when: An anchor's new tag lands on the wrong element, such as an em inside the paragraph.
 */

import { normalizeText } from "../../../domain/text.ts";

const SWAPPABLE_TAGS: ReadonlySet<string> = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "blockquote", "pre", "div"]);

export function blockHolding(element: Element): Element | null {
  const words = normalizeText(element.textContent);
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (normalizeText(at.textContent) !== words) return null;
    if (SWAPPABLE_TAGS.has(at.tagName.toLowerCase())) return at;
  }
  return null;
}
