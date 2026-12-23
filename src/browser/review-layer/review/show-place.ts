/*
 * read-when: A click on a card goes nowhere or to the wrong place, or open marks do not come back.
 */

import { KIND, STATE } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { paintQuoteOf } from "../../../domain/subject.ts";
import { withPageReading } from "../anchoring/reading-session.ts";
import type { Comments } from "./comments.ts";

function elementAt(range: Range): Element | null {
  const node = range.startContainer;
  if (!node.isConnected) return null;
  return node instanceof Element ? node : node.parentElement;
}

function scrollTo(element: Element): void {
  element.scrollIntoView({ block: "center", behavior: "smooth" });
}

export function showOnPage(id: string, on: {
  readonly document: Document;
  readonly highlights: Comments["highlights"];
  readonly locate: (id: string) => Element | null;
  readonly item: (id: string) => Item | null;
}): boolean {
  const { document: doc, highlights, locate, item } = on;
  const painted = highlights?.rangeFor(id) ?? null;
  const at = painted && elementAt(painted);
  if (painted && at) {
    scrollTo(at);
    highlights?.emphasize(painted);
    return true;
  }
  const element = locate(id);
  if (!element?.isConnected) return false;
  scrollTo(element);
  const whole = doc.createRange();
  whole.selectNodeContents(element);
  highlights?.emphasize(whole, paintQuoteOf(item(id)));
  return true;
}

function isMarked(item: Item): boolean {
  return (item.kind === KIND.COMMENT || item.kind === KIND.NOTE) && item.state !== STATE.HANDLED;
}

export function clearOthers(items: readonly Item[], comments: Pick<Comments, "highlights" | "boxFor" | "unpaint">): void {
  const here = new Set(items.map((item) => item.id));
  for (const id of comments.highlights?.paintedIds() ?? []) {
    if (!here.has(id) && !comments.boxFor(id)) comments.unpaint(id);
  }
}

function sayError(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

export function repaintOpen(items: readonly Item[], on: {
  readonly document: Document;
  readonly comments: Pick<Comments, "highlights" | "boxFor" | "repaint">;
  readonly hasTime?: () => boolean;
}): number {
  const { document: doc, comments, hasTime = (): boolean => true } = on;
  let hasFailed = false;
  let count = 0;
  comments.highlights?.ensureStylesheet();
  withPageReading(doc, () => {
    for (const item of items) {
      if (count > 0 && !hasTime()) return;
      count += 1;
      if (!isMarked(item) || comments.boxFor(item.id)) continue;
      try {
        comments.repaint(item.id, item);
      } catch (error) {
        if (!hasFailed) sayError(error);
        hasFailed = true;
      }
    }
  });
  return count;
}
