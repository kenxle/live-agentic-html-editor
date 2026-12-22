/*
 * read-when: A test of refusing to wash a container for a short quote fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { refusesWholeElement, refusesWholePaint } from "../../../../../src/browser/review-layer/protection/whole-paint.ts";
import type { SpanningRange } from "../../../../../src/browser/review-layer/protection/whole-paint.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

export function domTypesFit(element: Element, html: HTMLElement, svg: SVGElement, range: Range): boolean[] {
  return [
    refusesWholeElement(element, "q"),
    refusesWholeElement(html, null),
    refusesWholeElement(svg, undefined),
    refusesWholePaint(range, "q")
  ];
}

function article(): { doc: FakeDocument; main: FakeElement; long: FakeElement } {
  const doc = new FakeDocument();
  const long = doc.element("p", {}, "one long paragraph of many words that goes on and on and on");
  const main = doc.element("main", {}, doc.element("p", {}, "alpha beta gamma"), doc.element("p", {}, "delta epsilon zeta"));
  doc.body.append(main, long);
  return { doc, main, long };
}

function whole(element: FakeElement): SpanningRange {
  return { startContainer: element, endContainer: element, startOffset: 0, endOffset: element.childNodes.length };
}

test("a container of two blocks more than twice as long as the quote is refused", () => {
  const { main } = article();
  assert.equal(refusesWholeElement(main, "alpha beta gam"), true);
  assert.equal(refusesWholeElement(main, "alpha beta gamma delta"), false, "not more than twice as long");
  assert.equal(refusesWholeElement(main, null), false);
  assert.equal(refusesWholeElement(main, undefined), false);
});

test("a single block is never refused, however short the quote", () => {
  const { long } = article();
  assert.equal(refusesWholeElement(long, "a"), false);
});

test("only a range over one element's whole contents is judged", () => {
  const { main } = article();
  assert.equal(refusesWholePaint(whole(main), "alpha"), true);
  assert.equal(refusesWholePaint({ ...whole(main), endOffset: 1 }, "alpha"), false);
  assert.equal(refusesWholePaint({ ...whole(main), startOffset: 1 }, "alpha"), false);
  const text = main.childNodes[0];
  assert.ok(text);
  assert.equal(refusesWholePaint({ ...whole(main), endContainer: text }, "alpha"), false);
});

test("a short enough comment reads the words once and asks nothing about blocks", () => {
  const { doc, long } = article();
  const calls = (quote: string): number =>
    doc.pageCalls(() => {
      assert.equal(refusesWholeElement(long, quote), false);
    });
  const asked = calls("a");
  const fits = calls(long.textContent);
  assert.ok(fits < asked, String(fits) + " calls when the quote fits, " + String(asked) + " when it does not");
});
