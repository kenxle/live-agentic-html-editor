/*
 * read-when: Changing how a block being edited is found again after a rebuild, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { MINTED_REGION_ATTRIBUTE, findRegion, regionKeyFor } from "../../../../../src/browser/review-layer/protection/region-key.ts";
import { FakeDocument } from "../support/fake-page.ts";

export function domTypesFit(element: Element, doc: Document): Element | null {
  return findRegion(regionKeyFor(element), doc);
}

test("a region is named by the first attribute the page's own markup carries", () => {
  const doc = new FakeDocument();
  const authored = doc.element("p", { id: "x", "data-region": "note", "data-review-region": "intro" });
  assert.deepEqual(regionKeyFor(authored), {
    attribute: "data-review-region",
    value: "intro",
    selector: '[data-review-region="intro"]',
    minted: false
  });
  assert.equal(regionKeyFor(doc.element("p", { id: "x", "data-region": "note" })).selector, '[data-region="note"]');
  assert.equal(regionKeyFor(doc.element("p", { id: "feed" })).selector, '[id="feed"]');
});

test("an empty value and one with a quote in it are passed over", () => {
  const doc = new FakeDocument();
  assert.equal(regionKeyFor(doc.element("p", { "data-review-region": "", "data-region": 'say "hi"', id: "plain" })).attribute, "id");
});

test("with nothing to hold on to a name is minted, written on the element, and says so", () => {
  const doc = new FakeDocument();
  const first = doc.element("p");
  const key = regionKeyFor(first);
  assert.equal(key.minted, true);
  assert.equal(key.attribute, MINTED_REGION_ATTRIBUTE);
  assert.equal(first.getAttribute(MINTED_REGION_ATTRIBUTE), key.value);
  assert.notEqual(regionKeyFor(doc.element("p")).value, key.value);
});

test("a region is looked for by its selector", () => {
  const asked: string[] = [];
  const doc = {
    querySelector: (selector: string): string => {
      asked.push(selector);
      return "found";
    }
  };
  assert.equal(findRegion(regionKeyFor(new FakeDocument().element("p", { id: "feed" })), doc), "found");
  assert.deepEqual(asked, ['[id="feed"]']);
});
