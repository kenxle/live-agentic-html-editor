/*
 * read-when: A long passage cannot be opened out.
 */

import { setAttribute } from "./elements.ts";
import type { AttributeHolder } from "./elements.ts";

export interface QuoteNode extends AttributeHolder {
  readonly scrollHeight: number;
  readonly clientHeight: number;
}
export interface QuoteWatch {
  changed(quote: QuoteNode): void;
  shown(): void;
  stop(): void;
}

const OPEN = "data-lahe-quote-open";
const MORE = "data-lahe-more";

function isOpen(quote: QuoteNode): boolean {
  return quote.getAttribute(OPEN) === "true";
}

function overflows(quote: QuoteNode): boolean {
  return quote.scrollHeight > quote.clientHeight + 1;
}

export function markQuote(quote: QuoteNode, long: boolean): void {
  const open = isOpen(quote);
  const more = open || long;
  setAttribute(quote, MORE, more ? "true" : null);
  setAttribute(quote, "role", more ? "button" : null);
  setAttribute(quote, "tabindex", more ? "0" : null);
  setAttribute(quote, "aria-expanded", more ? String(open) : null);
  setAttribute(quote, "title", more ? (open ? "Click to shorten the passage" : "Click to show the whole passage") : null);
}

export function measureQuote(quote: QuoteNode): void {
  markQuote(quote, overflows(quote));
}

export function closeQuote(quote: QuoteNode): void {
  setAttribute(quote, OPEN, null);
}

export function toggleQuote(quote: QuoteNode): void {
  if (quote.getAttribute(MORE) !== "true") return;
  setAttribute(quote, OPEN, isOpen(quote) ? null : "true");
  measureQuote(quote);
}

export function createQuoteWatch(frame: (run: () => void) => unknown): QuoteWatch {
  const waiting = new Set<QuoteNode>();
  let asked = false;

  function measure(): void {
    asked = false;
    const seen: { readonly quote: QuoteNode; readonly long: boolean }[] = [];
    for (const quote of waiting) if (quote.clientHeight > 0) seen.push({ quote, long: overflows(quote) });
    for (const { quote, long } of seen) {
      waiting.delete(quote);
      markQuote(quote, long);
    }
  }

  function ask(): void {
    if (asked || waiting.size === 0) return;
    asked = true;
    frame(measure);
  }

  return {
    changed: (quote) => {
      waiting.add(quote);
      ask();
    },
    shown: ask,
    stop: () => {
      waiting.clear();
    }
  };
}
