/*
 * read-when: A test of the passage at the top of a card fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createQuoteWatch, markQuote, measureQuote, toggleQuote } from "../../../../../src/browser/review-layer/rail/quote-more.ts";
import type { QuoteNode, QuoteWatch } from "../../../../../src/browser/review-layer/rail/quote-more.ts";
import { fakeElement } from "./support/fake-element.ts";

export function domTypesFit(quote: HTMLElement, watch: QuoteWatch): void {
  watch.changed(quote);
  toggleQuote(quote);
}

interface FakeQuote extends QuoteNode {
  readonly log: string[];
  readonly writes: () => number;
  size: { scroll: number; client: number };
}

function quote(scroll: number, client: number, log: string[] = [], name = "q"): FakeQuote {
  const base = fakeElement();
  const node: FakeQuote = {
    log,
    writes: base.writes,
    size: { scroll, client },
    get scrollHeight() {
      log.push("read " + name);
      return node.size.scroll;
    },
    get clientHeight() {
      return node.size.client;
    },
    getAttribute: (key) => base.getAttribute(key),
    setAttribute: (key, value) => {
      log.push("write " + name);
      base.setAttribute(key, value);
    },
    removeAttribute: (key) => {
      base.removeAttribute(key);
    }
  };
  return node;
}

function watching(): { readonly watch: QuoteWatch; readonly frames: (() => void)[]; readonly frame: () => void } {
  const frames: (() => void)[] = [];
  return {
    frames,
    watch: createQuoteWatch((run) => frames.push(run)),
    frame: () => {
      for (const run of frames.splice(0)) run();
    }
  };
}

const says = (node: QuoteNode): (string | null)[] =>
  ["data-lahe-more", "role", "tabindex", "aria-expanded", "title"].map((name) => node.getAttribute(name));
const CLOSED = ["true", "button", "0", "false", "Click to show the whole passage"];
const PLAIN = [null, null, null, null, null];

test("a passage reads as a button only when there is more of it than shows", () => {
  const long = quote(80, 36);
  measureQuote(long);
  assert.deepEqual(says(long), CLOSED);
  const short = quote(36, 36);
  measureQuote(short);
  assert.deepEqual(says(short), PLAIN);
  long.size = { scroll: 37, client: 36 };
  measureQuote(long);
  assert.deepEqual(says(long), PLAIN, "one pixel over is rounding, not more words");
});

test("a press opens a long passage and closes it, and does nothing to a short one", () => {
  const long = quote(80, 36);
  measureQuote(long);
  long.size = { scroll: 80, client: 80 };
  toggleQuote(long);
  assert.equal(long.getAttribute("data-lahe-quote-open"), "true");
  assert.deepEqual(says(long), ["true", "button", "0", "true", "Click to shorten the passage"]);
  long.size = { scroll: 80, client: 36 };
  toggleQuote(long);
  assert.equal(long.getAttribute("data-lahe-quote-open"), null);
  assert.deepEqual(says(long), CLOSED);
  const short = quote(36, 36);
  toggleQuote(short);
  assert.equal(short.getAttribute("data-lahe-quote-open"), null);
});

test("marking the same answer twice writes once", () => {
  const long = quote(80, 36);
  markQuote(long, true);
  const before = long.writes();
  markQuote(long, true);
  assert.equal(long.writes(), before);
});

test("waiting passages are measured in one frame, every one read before any is written", () => {
  const log: string[] = [];
  const { watch, frames, frame } = watching();
  watch.changed(quote(80, 36, log, "a"));
  watch.changed(quote(80, 36, log, "b"));
  assert.equal(frames.length, 1);
  assert.equal(log.length, 0);
  frame();
  assert.equal(log.join(" ").replaceAll(/ ?write [ab]/g, ""), "read a read b");
  assert.equal(log.indexOf("write a"), 2, "no write before the last read");
  watch.shown();
  assert.equal(frames.length, 0, "measured once, and not again");
});

test("a passage in a tab that is not on screen is measured when the tab shows", () => {
  const { watch, frame } = watching();
  const hidden = quote(0, 0);
  watch.changed(hidden);
  frame();
  assert.deepEqual(says(hidden), PLAIN);
  hidden.size = { scroll: 80, client: 36 };
  watch.shown();
  frame();
  assert.deepEqual(says(hidden), CLOSED);
});

test("a rail that is taken down measures nothing more", () => {
  const { watch, frame } = watching();
  const long = quote(80, 36);
  watch.changed(long);
  watch.stop();
  frame();
  assert.deepEqual(says(long), PLAIN);
});
