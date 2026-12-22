/*
 * read-when: A note on a slide deck names the wrong slide, or none.
 */

import { isToolNode } from "../../../contract/markers.ts";
import type { SlideContext } from "../../../contract/record.ts";
import { blockTextFromNode } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { normalizeText } from "../../../domain/text.ts";
import { NEAR_MAX } from "../anchoring/describe.ts";
import { wordsOf } from "../anchoring/element-readers.ts";
import { SKIP_TAGS } from "../anchoring/page-tree.ts";

function isNotes(element: Element): boolean {
  return element.tagName.toLowerCase() === "aside" && element.classList.contains("notes");
}

function isElementSource(node: TextSourceNode): node is TextSourceNode & Element {
  return node.nodeType === 1;
}

function headingWordsOf(slide: Element): string | null {
  for (const heading of slide.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    if (heading.closest("aside.notes") || isToolNode(heading)) continue;
    const words = wordsOf(heading).slice(0, NEAR_MAX);
    if (words) return words;
  }
  return null;
}

function textOfSlide(slide: Element): string | null {
  const text = blockTextFromNode(slide, {
    skip: (node) => {
      if (node === slide || !isElementSource(node)) return false;
      return isToolNode(node) || Object.hasOwn(SKIP_TAGS, node.tagName.toLowerCase()) || isNotes(node);
    }
  });
  return normalizeText(text).slice(0, NEAR_MAX) || null;
}

export function slideContextOf(page: Document | null): SlideContext | null {
  if (!page) return null;
  let found: SlideContext | null = null;
  for (const deck of page.querySelectorAll(".reveal .slides")) {
    const leaves = [...deck.querySelectorAll("section:not(.stack)")];
    const slides = leaves.filter((slide) => slide.getAttribute("data-visibility") !== "uncounted");
    const present = leaves.filter((slide) => slide.classList.contains("present"));
    const [current, second] = present;
    if (!current || second) continue;
    if (found) return null;
    const uncounted = current.getAttribute("data-visibility") === "uncounted";
    found = {
      index: uncounted ? null : slides.indexOf(current) + 1,
      total: slides.length,
      uncounted,
      id: current.getAttribute("id"),
      heading: headingWordsOf(current),
      text: textOfSlide(current)
    };
  }
  return found;
}
