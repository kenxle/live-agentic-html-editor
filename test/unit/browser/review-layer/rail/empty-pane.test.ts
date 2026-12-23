/*
 * read-when: An empty rail says the wrong thing, or a load is slow while the rail asks whether the page is empty.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { OVERLAY_ROOT_ID } from "../../../../../src/contract/markers.ts";
import { createEmptyPane } from "../../../../../src/browser/review-layer/rail/empty-pane.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";
import { asDocument, asFake, fakePage } from "./support/fake-dom.ts";

function paneOn(page: FakeDocument) {
  const rail = fakePage();
  const pane = createEmptyPane(
    asDocument({
      body: page.body,
      createElement: (tag: string) => Object.assign(rail.createElement(tag), { replaceChildren: () => undefined }),
      querySelector: () => null
    })
  );
  return { pane, says: () => asFake(pane.node).getAttribute("data-lahe-empty") ?? "plain" };
}

function pageOf(paragraphs: number): FakeDocument {
  const page = new FakeDocument();
  const made: FakeElement[] = [...Array(paragraphs).keys()].map((at) => page.element("p", {}, "Paragraph " + String(at)));
  page.body.append(page.element("main", {}, ...made));
  return page;
}

test("a page with words is not empty, and one with only blank blocks or Lahe's own host is", () => {
  const full = paneOn(pageOf(1));
  full.pane.draw(false);
  assert.equal(full.says(), "plain");
  const page = pageOf(0);
  page.body.append(page.element("p", {}, "  "), page.element("div", { id: OVERLAY_ROOT_ID }, page.element("p", {}, "a card")));
  const empty = paneOn(page);
  empty.pane.draw(false);
  assert.equal(empty.says(), "page");
  page.body.append(page.element("p", {}, "first words"));
  empty.pane.draw(false);
  assert.equal(empty.says(), "plain");
});

test("asking whether the page is empty stops at the first block with words, however long the page is", () => {
  const cost = (paragraphs: number): number => {
    const page = pageOf(paragraphs);
    const { pane } = paneOn(page);
    return page.pageCalls(() => {
      pane.draw(false);
    });
  };
  assert.equal(cost(2000), cost(2));
});
