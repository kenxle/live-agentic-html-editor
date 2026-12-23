/*
 * read-when: Changing which record a block belongs to or where a record is found, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createRecordFinder } from "../../../../../src/browser/review-layer/editing/record-finder.ts";
import type { RecordFinder } from "../../../../../src/browser/review-layer/editing/record-finder.ts";
import { mint } from "../../../../../src/browser/review-layer/anchoring/mint-reference.ts";
import { STATE, emptyRegion } from "../../../../../src/contract/record.ts";
import type { Item, Region } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

const fixtures = createFixtures({ seed: "finder" });
const WORDS = "Runners come back too fast.";
const REWORDED = "Start slower than you think you should.";

function isDocument(value: unknown): value is Document {
  return value instanceof FakeDocument;
}
function isElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && "tagName" in value;
}
function real(element: FakeElement | undefined): Element {
  const given: unknown = element;
  assert.ok(isElement(given));
  return given;
}

interface Page {
  readonly doc: FakeDocument;
  readonly items: Item[];
  readonly finder: RecordFinder;
  at: (index: number) => Element;
}

function pageOf(...texts: readonly string[]): Page {
  const doc = new FakeDocument();
  doc.body.append(doc.element("main", {}, ...texts.map((text) => doc.element("p", {}, text))));
  const items: Item[] = [];
  const given: unknown = doc;
  assert.ok(isDocument(given));
  const finder = createRecordFinder({
    document: given,
    records: { all: () => items, current: (id) => items.find((item) => item.id === id) ?? null }
  });
  return { doc, items, finder, at: (index) => real(doc.querySelectorAll("p")[index]) };
}

function regionOf(page: Page, index: number): Region {
  const element = page.doc.querySelectorAll("p")[index];
  assert.ok(element);
  return { ...emptyRegion(), ref: mint({ element, root: page.doc.body }) };
}

function editAt(page: Page, index: number, more: Partial<Item> = {}): Item {
  const item = fixtures.edit({ before: WORDS, before_html: WORDS, after: REWORDED, after_html: REWORDED, region: regionOf(page, index), ...more });
  page.items.push(item);
  return item;
}

test("an edit is found by the words it left, when its first words are gone from the page", () => {
  const page = pageOf("Before.", WORDS, "After.");
  const item = editAt(page, 1);
  page.doc.querySelectorAll("p")[1]?.setText(REWORDED);
  assert.equal(page.finder.placeOf(item), page.at(1));
  assert.equal(page.finder.editOn(page.at(1))?.item.id, item.id);
  assert.equal(page.finder.editOn(page.at(0)), null);
});

test("an element remembered for one of several blocks with the same words wins over a search", () => {
  const page = pageOf(WORDS, "Between.", WORDS);
  const item = editAt(page, 0);
  page.finder.remember(item.id, page.at(2));
  assert.equal(page.finder.placeOf(item), page.at(2));
  assert.equal(page.finder.editOn(page.at(2))?.item.id, item.id);
  assert.equal(page.finder.editOn(page.at(0)), null);
});

test("an element taken off the page is searched for again", () => {
  const page = pageOf("Before.", WORDS);
  const item = editAt(page, 1);
  const old = page.doc.querySelectorAll("p")[1];
  page.finder.remember(item.id, real(old));
  const [main] = page.doc.querySelectorAll("main");
  assert.ok(old && main);
  main.remove(old);
  assert.equal(page.finder.placeOf(item), null);
  main.append(page.doc.element("p", {}, REWORDED));
  assert.equal(page.finder.placeOf(item), page.at(1));
});

test("an edit the agent placed or refused has let go of its block", () => {
  const page = pageOf(WORDS);
  const item = editAt(page, 0, { state: STATE.HANDLED });
  page.finder.remember(item.id, page.at(0));
  assert.equal(page.finder.editOn(page.at(0)), null);
  page.items[0] = { ...item, state: STATE.NOT_HANDLED };
  assert.equal(page.finder.editOn(page.at(0)), null);
  page.items[0] = { ...item, state: STATE.READY };
  assert.equal(page.finder.editOn(page.at(0))?.item.id, item.id);
});

test("an edit with new blocks is found by its anchor's words, not by the words of the whole", () => {
  const page = pageOf("Before.", WORDS, "Then stop at ten minutes of easy running.");
  const region = regionOf(page, 1);
  const item = fixtures.runItem({
    before: WORDS,
    before_html: WORDS,
    anchor_after_html: REWORDED,
    new_blocks: [{ tag: "p", html: "Then stop at ten minutes of easy running." }],
    region
  });
  page.items.push(item);
  page.doc.querySelectorAll("p")[1]?.setText(REWORDED);
  assert.equal(page.finder.placeOf(item), page.at(1));
  const edit = page.finder.editOn(page.at(2));
  assert.equal(edit?.item.id, item.id);
  assert.equal(edit.anchor, page.at(1));
  assert.deepEqual(edit.added.map(({ element }) => element), [page.at(2)]);
  assert.deepEqual(page.finder.ownBlocks(item, edit.anchor), [page.at(2)]);
});

test("a page block with the words of a later new block is not the reviewer's", () => {
  const page = pageOf(WORDS, "The page has its own words here.", "Then stretch.");
  const item = fixtures.runItem({
    before: WORDS,
    before_html: WORDS,
    anchor_after_html: WORDS,
    new_blocks: [{ tag: "p", html: "A first block that is gone from the page." }, { tag: "p", html: "Then stretch." }],
    region: regionOf(page, 0)
  });
  page.items.push(item);
  assert.deepEqual(page.finder.ownBlocks(item, page.at(0)), []);
});

test("with no page nothing is found and nothing breaks", () => {
  const item = fixtures.edit();
  const finder = createRecordFinder({ document: null, records: { all: () => [item], current: () => item } });
  assert.equal(finder.placeOf(item), null);
});
