/*
 * read-when: Changing how one reading of the page works out words, siblings or the text around an element, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import type { PageReading } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { isSkipped } from "../../../../../src/browser/review-layer/anchoring/page-tree.ts";
import { blockTextFromNode } from "../../../../../src/domain/block-text.ts";
import { normalizeText } from "../../../../../src/domain/text.ts";
import { FakeDocument, FakeObserver } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";
import { randomPage } from "../support/random-page.ts";
import { compareRenewed } from "../support/reading-comparison.ts";

function paragraphs(doc: FakeDocument, ...texts: string[]): FakeElement[] {
  const made = texts.map((text) => doc.element("p", {}, text));
  doc.body.append(...made);
  return made;
}

test("words leave out skipped elements, except the one asked about", () => {
  const doc = new FakeDocument();
  const chart = doc.element("svg", {}, doc.element("title", {}, "Revenue"), doc.element("text", {}, "Q1"));
  const p = doc.element("p", {}, "Read  the", chart, " chart.", doc.element("span", { "data-lahe": "chrome" }, "chip"));
  doc.body.append(p);
  const reading = readPage(doc.body);
  assert.equal(reading.words(p), "Read the chart.");
  assert.match(reading.words(chart), /Q1/);
});

test("an element's siblings are its parent's unskipped children, and a skipped element is counted beside them", () => {
  const doc = new FakeDocument();
  const chart = doc.element("svg");
  const first = doc.element("p", {}, "one");
  const last = doc.element("p", {}, "two");
  doc.body.append(first, doc.element("script", {}, "x"), chart, last);
  const reading = readPage(doc.body);
  assert.deepEqual(reading.siblings(first), { list: [first, last], at: 0, after: 1 });
  assert.deepEqual(reading.siblings(last), { list: [first, last], at: 1, after: 2 });
  assert.deepEqual(reading.siblings(chart), { list: [first, last], at: 1, after: 1 });
  assert.equal(reading.tagOrdinal(last), 2);
  assert.equal(reading.tagOrdinal(doc.body), 0);
});

test("the rings run from the element upward, only where there is more than one sibling", () => {
  const doc = new FakeDocument();
  const target = doc.element("em", {}, "Approve");
  const line = doc.element("p", {}, target);
  const card = doc.element("div", {}, doc.element("h3", {}, "a.md"), line);
  const other = doc.element("div", {}, "other card");
  doc.body.append(card, other);
  const reading = readPage(doc.body);
  assert.deepEqual(reading.rings(target), [line, card]);
  assert.deepEqual(reading.sides(line), { before: "a.md", after: "" });
  assert.deepEqual(reading.sides(card), { before: "", after: "other card" });
});

test("an element with no ring, and the scope itself, have one ring with nothing around it", () => {
  const doc = new FakeDocument();
  const only = doc.element("p", {}, "alone");
  const main = doc.element("main", {}, only);
  doc.body.append(main);
  const reading = readPage(main);
  assert.deepEqual(reading.rings(only), [only]);
  assert.deepEqual(reading.sides(only), { before: "", after: "" });
  assert.deepEqual(reading.rings(main), [main]);
  doc.body.append(doc.element("aside", {}, "beside the scope"));
  assert.deepEqual(readPage(main).sides(main), { before: "", after: "" });
});

test("the text on each side is the siblings' words in order, blanks left out, joined once", () => {
  const doc = new FakeDocument();
  const [, , , target] = paragraphs(doc, "  one ", "   ", "two\nwords", "here", "e\u200B\u0301 joins", "last");
  assert.ok(target);
  const sides = readPage(doc.body).sides(target);
  assert.equal(sides.before, "one two words");
  assert.equal(sides.after, "\u00E9 joins last");
});

test("elements, tags, stamps and choice groups are indexed over the scope and every reached element", () => {
  const doc = new FakeDocument();
  const chart = doc.element("svg", { "data-lahe-id": "e1" }, doc.element("g", { "data-lahe-id": "e2" }));
  const group = doc.element("div", { class: "wide choice", "data-choice": "pick" });
  const plain = doc.element("div", { "data-choice": "pick" });
  doc.body.setAttribute("data-lahe-id", "constructor");
  doc.body.append(doc.element("div", {}, chart), group, plain);
  const reading = readPage(doc.body);
  assert.equal(reading.elements().length, 4);
  assert.deepEqual(reading.withTag("svg"), [chart]);
  assert.deepEqual(reading.withTag("body"), [doc.body]);
  assert.deepEqual(reading.withStamp("e1"), [chart]);
  assert.deepEqual(reading.withStamp("e2"), []);
  assert.deepEqual(reading.withStamp("constructor"), [doc.body]);
  assert.deepEqual(reading.withStamp("toString"), []);
  assert.deepEqual(reading.withStamp(""), []);
  assert.deepEqual(reading.choiceGroups("pick"), [group]);
  assert.deepEqual(reading.choiceGroups("none"), []);
});

test("making a reading reads nothing, and each fact is read from the page at most once", () => {
  const doc = new FakeDocument();
  const rows = [...Array(30).keys()].map((i) => doc.element("li", { class: "row" }, doc.element("b", {}, "row " + String(i))));
  doc.body.append(doc.element("ul", {}, ...rows));
  let reading = readPage(doc.body);
  assert.equal(doc.pageCalls(() => (reading = readPage(doc.body))), 0);
  const askEverything = (): void => {
    for (const element of [doc.body, ...rows]) {
      reading.words(element);
      reading.siblings(element);
      reading.tagOrdinal(element);
      reading.sides(element);
      reading.rings(element);
      reading.heading(element);
    }
    reading.withTag("li");
    reading.withStamp("none");
    reading.choiceGroups("none");
  };
  const first = doc.pageCalls(askEverything);
  assert.ok(first > 0);
  assert.equal(doc.pageCalls(askEverything), 0);
});

test("a renewed reading answers what a fresh one does, after any change to the page", () => {
  let compared = 0;
  let renewed = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const run = compareRenewed(seed, 15);
    assert.deepEqual(run.different.slice(0, 5), []);
    compared += run.compared;
    renewed += run.renewed;
  }
  assert.ok(compared > 100000, String(compared));
  assert.ok(renewed > 500, String(renewed));
});

test("the comparison can fail: a change that is not handed over shows", () => {
  let different = 0;
  for (let seed = 1; seed <= 10; seed += 1) different += compareRenewed(seed, 15, (changes) => changes.slice(1)).different.length;
  assert.ok(different > 0);
});

test("an attribute nothing depends on gives the same reading, one a guess uses a new one that knows as much", () => {
  const doc = new FakeDocument();
  const [p] = paragraphs(doc, "one", "two");
  assert.ok(p);
  const observer = new FakeObserver(doc.watchers);
  observer.observe();
  const reading = readPage(doc.body);
  reading.words(doc.body);
  const { places } = reading.stamp();
  p.setAttribute("style", "color: red");
  assert.equal(reading.renew(observer.takeRecords()), reading);
  p.setAttribute("class", "x");
  const renewed = reading.renew(observer.takeRecords());
  assert.notEqual(renewed, reading);
  assert.equal(renewed.stamp().places, places);
  assert.equal(doc.pageCalls(() => renewed.words(doc.body)), 0);
});

test("a write reads the changed block again and nothing else, however long the page is", () => {
  const callsAfterOneWrite = (count: number): number => {
    const doc = new FakeDocument();
    const blocks = [...Array(count).keys()].map((i) => doc.element("p", {}, "paragraph " + String(i)));
    doc.body.append(doc.element("main", {}, ...blocks));
    const observer = new FakeObserver(doc.watchers);
    observer.observe();
    const reading = readPage(doc.body);
    const find = (from: PageReading): void => {
      for (const element of from.elements()) from.words(element);
      from.withStamp("none");
      from.withTag("p");
    };
    find(reading);
    blocks[3]?.setText("rewritten");
    const renewed = reading.renew(observer.takeRecords());
    const calls = doc.pageCalls(() => { find(renewed); });
    assert.equal(renewed.words(doc.body).includes("rewritten"), true);
    return calls;
  };
  const small = callsAfterOneWrite(10);
  assert.ok(small > 0 && small < 6, String(small));
  assert.equal(callsAfterOneWrite(400), small);
});

test("words put together from parts are the words of the element read whole", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const doc = randomPage(seed, 200, seed % 2 === 0 ? 20 : 6);
    const reading = readPage(doc.body);
    for (const element of [doc.body, ...reading.elements()]) {
      const whole = blockTextFromNode(element, { skip: (node) => node !== element && isSkipped(node) });
      assert.equal(reading.words(element), normalizeText(whole), "seed " + String(seed));
    }
  }
});

test("the words of nested containers read each text node once between them", () => {
  const doc = new FakeDocument();
  let nested = doc.element("div", {}, doc.element("p", {}, "deep words"));
  for (let i = 0; i < 30; i += 1) nested = doc.element("div", {}, nested);
  doc.body.append(nested);
  const reading = readPage(doc.body);
  const calls = doc.pageCalls(() => {
    for (const element of [doc.body, ...reading.elements()]) assert.equal(reading.words(element), "deep words");
  });
  assert.ok(calls < 33 * 6, String(calls));
});
