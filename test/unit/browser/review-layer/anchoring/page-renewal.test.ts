/*
 * read-when: Adding a fact to a page reading, or one of these tests says a fact outlived the change that ends it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CHANGES_KEPT_UNASKED, MOST_CHANGED_PLACES } from "../../../../../src/browser/review-layer/anchoring/found-places.ts";
import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import type { PageReading } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { FakeDocument, FakeObserver } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

interface Page {
  readonly doc: FakeDocument;
  named(name: string): FakeElement;
}
interface Fact {
  readonly fact: string;
  readonly ask: (reading: PageReading, page: Page) => unknown;
  readonly change: (page: Page) => void;
  readonly before: unknown;
  readonly after: unknown;
}

const FILLER = "Filler that says nothing the tests look for. ".repeat(40);

function build(): Page {
  const doc = new FakeDocument();
  const parts = new Map<string, FakeElement>();
  const make = (name: string, tag: string, attributes: Record<string, string>, ...children: (FakeElement | string)[]): FakeElement => {
    const made = doc.element(tag, attributes, ...children);
    parts.set(name, made);
    return made;
  };
  doc.body.append(
    make("top", "section", {}, make("heading", "h2", {}, "Doors"), make("first", "p", {}, "The door is ", make("inline", "em", {}, "green"), " today.")),
    doc.element("p", {}, FILLER),
    make("bottom", "section", {}, make("last", "p", {}, "The gate is red."), make("picture", "img", { src: "a.png" })),
    make("chart", "svg", {}, make("bar", "text", {}, "Q1")),
    make("group", "div", { class: "choice", "data-choice": "pick" }, "Pick one.")
  );
  const named = (name: string): FakeElement => {
    const found = parts.get(name);
    assert.ok(found, name);
    return found;
  };
  return { doc, named };
}

const count = (list: readonly unknown[]): number => list.length;

const FACTS: readonly Fact[] = [
  { fact: "words, when a text changes", ask: (r, p) => r.words(p.named("last")), change: (p) => { p.named("last").setText("The gate is blue."); }, before: "The gate is red.", after: "The gate is blue." },
  { fact: "words of a container, when a text in an inline child changes", ask: (r, p) => r.words(p.named("top")), change: (p) => { p.named("inline").setText("grey"); }, before: "Doors The door is green today.", after: "Doors The door is grey today." },
  { fact: "words, when a child becomes Lahe's own", ask: (r, p) => r.words(p.named("top")), change: (p) => { p.named("heading").setAttribute("data-lahe", "chrome"); }, before: "Doors The door is green today.", after: "The door is green today." },
  { fact: "unskipped children, when one comes", ask: (r, p) => count(r.inner(p.named("top"))), change: (p) => { p.named("top").append(p.doc.element("p", {}, "new")); }, before: 2, after: 3 },
  { fact: "unskipped children, when one becomes Lahe's own", ask: (r, p) => count(r.inner(p.named("top"))), change: (p) => { p.named("first").setAttribute("data-lahe", "wrap"); }, before: 2, after: 1 },
  { fact: "siblings, when one leaves", ask: (r, p) => r.siblings(p.named("first")).at, change: (p) => { p.named("top").remove(p.named("heading")); }, before: 1, after: 0 },
  { fact: "number among same tags, when one comes before", ask: (r, p) => r.tagOrdinal(p.named("last")), change: (p) => { p.named("bottom").insert(p.doc.element("p", {}, "new"), 0); }, before: 1, after: 2 },
  { fact: "text beside, when a neighbour's words change", ask: (r, p) => r.sides(p.named("first")).before, change: (p) => { p.named("heading").setText("Windows"); }, before: "Doors", after: "Windows" },
  { fact: "rings, when the only neighbour leaves", ask: (r, p) => r.rings(p.named("first"))[0] === p.named("first"), change: (p) => { p.named("top").remove(p.named("heading")); }, before: true, after: false },
  { fact: "heading, when its words change", ask: (r, p) => r.heading(p.named("first")), change: (p) => { p.named("heading").setText("Windows"); }, before: "Doors", after: "Windows" },
  { fact: "heading, when a new one comes nearer", ask: (r, p) => r.heading(p.named("last")), change: (p) => { p.named("bottom").insert(p.doc.element("h3", {}, "Gates"), 0); }, before: "Doors", after: "Gates" },
  { fact: "heading, when the nearest one leaves", ask: (r, p) => r.heading(p.named("last")), change: (p) => { p.named("top").remove(p.named("heading")); }, before: "Doors", after: null },
  { fact: "signature, when an attribute it is made of changes", ask: (r) => count(r.innermostWithSignature("src=b.png", "embedded")), change: (p) => { p.named("picture").setAttribute("src", "b.png"); }, before: 0, after: 1 },
  { fact: "signature of a drawing, when something in it changes", ask: (r, p) => r.signature(p.named("chart"), "embedded").includes("Q2"), change: (p) => { p.named("bar").setText("Q2"); }, before: false, after: true },
  { fact: "stamp, when it is written", ask: (r) => count(r.withStamp("e1")), change: (p) => { p.named("last").setAttribute("data-lahe-id", "e1"); }, before: 0, after: 1 },
  { fact: "stamp, when a stamped element comes inside another", ask: (r) => count(r.withStamp("e1")), change: (p) => { p.named("top").append(p.doc.element("div", {}, p.doc.element("p", { "data-lahe-id": "e1" }))); }, before: 0, after: 1 },
  { fact: "stamp, when its element is under one that became Lahe's own", ask: (r) => count(r.choiceGroups("pick")), change: (p) => { p.named("group").setAttribute("data-lahe", "chrome"); }, before: 1, after: 0 },
  { fact: "author's region, when it goes", ask: (r) => count(r.withAuthorName("gate")), change: (p) => { p.named("last").setAttribute("data-review-region", "gate"); }, before: 0, after: 1 },
  { fact: "choice group, when it loses the class", ask: (r) => count(r.choiceGroups("pick")), change: (p) => { p.named("group").setAttribute("class", "plain"); }, before: 1, after: 0 },
  { fact: "all elements, when one leaves", ask: (r) => count(r.elements()), change: (p) => { p.named("bottom").remove(p.named("picture")); }, before: 10, after: 9 },
  { fact: "elements by tag, when one comes", ask: (r) => count(r.withTag("img")), change: (p) => { p.named("top").append(p.doc.element("img")); }, before: 1, after: 2 },
  { fact: "text as compared, when a text in it changes", ask: (r, p) => r.textIn(p.named("first")), change: (p) => { p.named("inline").setText("grey"); }, before: "The door is green today.", after: "The door is grey today." },
  { fact: "markup, when an attribute nothing else depends on changes in it", ask: (r, p) => r.markupIn(p.named("first")), change: (p) => { p.named("inline").setAttribute("style", "x"); }, before: "The door is <em>green</em> today.", after: 'The door is <em style="x">green</em> today.' },
  { fact: "a found place, when a second copy comes far away", ask: (r) => count(r.innermostWithWords("The gate is red.")), change: (p) => { p.named("top").append(p.doc.element("p", {}, "The gate is red.")); }, before: 1, after: 2 },
  { fact: "a found place, when a text elsewhere becomes a second copy", ask: (r) => count(r.innermostWithWords("The gate is red.")), change: (p) => { p.named("inline").setText("The gate is red."); }, before: 1, after: 2 },
  { fact: "a found place, when its element leaves", ask: (r) => count(r.innermostWithWords("The gate is red.")), change: (p) => { p.named("bottom").remove(p.named("last")); }, before: 1, after: 0 },
  { fact: "a found place, when its element is hidden with what holds it", ask: (r) => count(r.innermostWithWords("The gate is red.")), change: (p) => { p.named("bottom").setAttribute("data-lahe", "chrome"); }, before: 1, after: 0 },
  { fact: "a found place, when its words change", ask: (r) => count(r.innermostWithWords("gate is red")), change: (p) => { p.named("last").setText("The gate is blue."); }, before: 1, after: 0 },
  { fact: "a text not found, when it runs over the edge of what came", ask: (r) => count(r.innermostWithWords("today. Tomorrow")), change: (p) => { p.named("top").append(p.doc.element("p", {}, "Tomorrow it is painted.")); }, before: 0, after: 1 },
  { fact: "a text not found, when what stood between leaves", ask: (r) => count(r.innermostWithWords("today. The gate")), change: (p) => { const filler = p.doc.body.elements[1]; assert.ok(filler); p.doc.body.remove(filler); }, before: 0, after: 1 },
  { fact: "a text in a skipped element, when that element is shown", ask: (r) => count(r.innermostWithWords("hidden words")), change: (p) => { p.named("group").removeAttribute("data-lahe"); }, before: 0, after: 1 }
];

function watched(page: Page): FakeObserver {
  const observer = new FakeObserver(page.doc.watchers);
  observer.observe();
  return observer;
}

for (const { fact, ask, change, before, after } of FACTS) {
  test("a renewed reading sees " + fact, () => {
    const page = build();
    if (fact.includes("skipped element")) {
      page.named("group").setText("hidden words");
      page.named("group").setAttribute("data-lahe", "chrome");
    }
    const observer = watched(page);
    const reading = readPage(page.doc.body);
    assert.equal(ask(reading, page), before);
    change(page);
    assert.equal(ask(reading.renew(observer.takeRecords()), page), after);
  });
}

test("an accent that joins the letter before it is found in its own element only while the text around holds it too", () => {
  const doc = new FakeDocument();
  const accent = doc.element("em", {}, "\u0301bc");
  const p = doc.element("p", {}, "a", accent, " and \u0301bc");
  doc.body.append(p, doc.element("p", {}, FILLER));
  const observer = new FakeObserver(doc.watchers);
  observer.observe();
  const reading = readPage(doc.body);
  assert.deepEqual(reading.innermostWithWords("\u0301bc"), [accent]);
  const tail = p.childNodes[2];
  assert.ok(tail);
  p.writeText(tail, " and no more");
  assert.deepEqual(reading.renew(observer.takeRecords()).innermostWithWords("\u0301bc"), []);
});

test("a text asked for once is not searched again, whatever else changes, until it could be somewhere new", () => {
  const page = build();
  const observer = watched(page);
  let reading = readPage(page.doc.body);
  const found = reading.innermostWithWords("The gate is red.");
  page.named("inline").setText("grey");
  reading = reading.renew(observer.takeRecords());
  assert.equal(reading.innermostWithWords("The gate is red."), found, "the same list, not one made again");
  page.named("last").append(" Indeed.");
  reading = reading.renew(observer.takeRecords());
  assert.notEqual(reading.innermostWithWords("The gate is red."), found);
});

test("two changes to one container before anybody asks still touch only what came", () => {
  const page = build();
  const observer = watched(page);
  let reading = readPage(page.doc.body);
  const found = reading.innermostWithWords("The gate is red.");
  for (const text of ["First new block.", "Second new block."]) {
    page.doc.body.insert(page.doc.element("p", {}, text), 0);
    reading = reading.renew(observer.takeRecords());
  }
  assert.equal(reading.innermostWithWords("The gate is red."), found);
});

test("found places nobody asks for are let go after a few changes", () => {
  const page = build();
  const observer = watched(page);
  let reading = readPage(page.doc.body);
  const found = reading.innermostWithWords("The gate is red.");
  for (let i = 0; i <= CHANGES_KEPT_UNASKED; i += 1) {
    page.named("inline").setText("shade " + String(i));
    reading = reading.renew(observer.takeRecords());
    reading.innermostWithWords("Doors");
  }
  assert.notEqual(reading.innermostWithWords("The gate is red."), found);
  assert.deepEqual(reading.innermostWithWords("The gate is red."), found);
});

test("more changed places than are worth following drop the found places, and the answers stay right", () => {
  const page = build();
  const observer = watched(page);
  let reading = readPage(page.doc.body);
  const found = reading.innermostWithWords("The gate is red.");
  const rows = [...Array(MOST_CHANGED_PLACES + 1).keys()].map((i) => page.doc.element("p", {}, "row " + String(i)));
  page.named("top").append(...rows);
  reading = reading.renew(observer.takeRecords());
  reading.words(page.doc.body);
  for (const row of rows) row.append(" again");
  reading = reading.renew(observer.takeRecords());
  assert.notEqual(reading.innermostWithWords("The gate is red."), found);
  assert.deepEqual(reading.innermostWithWords("The gate is red."), found);
  assert.equal(reading.innermostWithWords("row 1000 again").length, 1);
});
