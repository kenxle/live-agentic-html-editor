/*
 * read-when: Changing which heading an element is under, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

function headingFor(doc: FakeDocument, element: FakeElement): string | null {
  return readPage(doc.body).heading(element);
}

test("the heading before the element wins, then one higher up, and the scope has none", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "words");
  const later = doc.element("p", {}, "more");
  const section = doc.element("section", {}, doc.element("h3", {}, " Near  one "), p);
  doc.body.append(doc.element("h1", {}, "Title"), doc.element("p", {}, "lede"), section, doc.element("div", {}, later));
  assert.equal(headingFor(doc, p), "Near one");
  assert.equal(headingFor(doc, later), "Near one");
  assert.equal(headingFor(doc, section), "Title");
  assert.equal(headingFor(doc, doc.body), null);
});

test("a page with no heading before the element answers none", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "words");
  doc.body.append(p, doc.element("h2", {}, "After"));
  assert.equal(headingFor(doc, p), null);
});

test("an icon with no words looks forward for its own panel's heading", () => {
  const doc = new FakeDocument();
  const a = doc.element("span");
  const b = doc.element("span");
  const c = doc.element("span");
  const d = doc.element("svg", {}, doc.element("title", {}, "a drawing"));
  const e = doc.element("span");
  doc.body.append(
    doc.element("h2", {}, "Earlier panel"),
    doc.element("div", {}, a, doc.element("h3", {}, "Panel A"), doc.element("p", {}, "panel a words")),
    doc.element("div", {}, b, doc.element("p", {}, "text first"), doc.element("h3", {}, "Panel B")),
    doc.element("div", {}, c, ...Array.from({ length: 2150 }, () => doc.element("i")), doc.element("h3", {}, "Panel C")),
    doc.element("div", {}, d, doc.element("h3", {}, "Panel D")),
    doc.element("div", {}, e, doc.element("h3"), doc.element("h4", {}, "Panel E"))
  );
  const reading = readPage(doc.body);
  assert.equal(reading.heading(a), "Panel A");
  assert.equal(reading.heading(b), "Panel A");
  assert.equal(reading.heading(c), "Panel C");
  assert.equal(reading.heading(d), "Panel D");
  assert.equal(reading.heading(e), "Panel E");
});

test("a heading inside a later sibling does not count for the forward look", () => {
  const doc = new FakeDocument();
  const icon = doc.element("span");
  doc.body.append(doc.element("h2", {}, "Before"), doc.element("div", {}, icon, doc.element("div", {}, doc.element("h3", {}, "Inside"))));
  assert.equal(headingFor(doc, icon), "Before");
});

test("inside a sibling the last worded heading wins, and a heading in a heading beats the outer one", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "x");
  const inner = doc.element("h3", {}, "inner heading");
  doc.body.append(doc.element("div", {}, doc.element("h2", {}, "first"), doc.element("h2", {}, "Outer ", inner)), p);
  assert.equal(headingFor(doc, p), "inner heading");
});

test("skipped elements, tool chrome and wordless headings are passed over", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "x");
  doc.body.append(
    doc.element("h1", {}, "Title"),
    doc.element("script", {}, doc.element("h2", {}, "inside a script")),
    doc.element("div", { "data-lahe": "chrome" }, doc.element("h2", {}, "inside chrome")),
    doc.element("div", {}, doc.element("template", {}, doc.element("h2", {}, "inside a template"))),
    doc.element("h3", {}, "   "),
    p
  );
  assert.equal(headingFor(doc, p), "Title");
});

test("a budget does not exist: a heading is found from past a long list, and from a big heading", () => {
  const doc = new FakeDocument();
  const after = doc.element("p", {}, "after the list");
  doc.body.append(
    doc.element("h2", {}, "Top of the page"),
    ...[...Array(2150).keys()].map((i) => doc.element("span", {}, "item " + String(i))),
    after
  );
  assert.equal(headingFor(doc, after), "Top of the page");

  const other = new FakeDocument();
  const under = other.element("p", {}, "x");
  const words = [...Array(2150).keys()].map((i) => other.element("span", {}, "w" + String(i) + " "));
  other.body.append(other.element("section", {}, other.element("h3", {}, ...words)), under);
  assert.match(headingFor(other, under) ?? "", /^w0 w1 /);
});

test("asking for every element's heading costs one pass over the page", () => {
  const costFor = (rows: number): number => {
    const doc = new FakeDocument();
    const made = [...Array(rows).keys()].map((i) => doc.element("div", {}, doc.element("span", {}, i % 2 === 0 ? "" : "w")));
    doc.body.append(doc.element("h2", {}, "Head"), doc.element("div", {}, ...made));
    const reading = readPage(doc.body);
    const all = reading.elements();
    return doc.pageCalls(() => {
      for (const element of all) reading.heading(element);
    });
  };
  const small = costFor(500);
  const large = costFor(2000);
  assert.ok(large <= small * 4.5, "grows with the page, not with its square: " + String(small) + " then " + String(large));
  assert.ok(large < 2000 * 2 * 8, String(large));
});

test("ten thousand siblings with no heading do not overflow or cost their square", () => {
  const doc = new FakeDocument();
  const made = Array.from({ length: 10000 }, () => doc.element("i", {}, "x"));
  doc.body.append(...made);
  const reading = readPage(doc.body);
  const started = process.cpuUsage().user;
  for (const element of made) assert.equal(reading.heading(element), null);
  assert.ok((process.cpuUsage().user - started) / 1000 < 5000);
});

test("a paragraph before a new heading still belongs to the preceding heading", () => {
  const doc = new FakeDocument();
  const paragraph = doc.element("p", {}, "Still in the first section.");
  doc.body.append(doc.element("h2", {}, "First"), paragraph, doc.element("h2", {}, "Second"));
  assert.equal(headingFor(doc, paragraph), "First");
});

test("a constructor tag is not a heading in any lookup direction", () => {
  for (const kind of ["before", "after", "nested"]) {
    const doc = new FakeDocument();
    const target = doc.element(kind === "after" ? "svg" : "p", {}, kind === "after" ? "" : "Body");
    const decoy = doc.element("constructor", {}, "Decoy");
    const local = kind === "before" ? [decoy, target] : kind === "after" ? [target, decoy] : [doc.element("div", {}, decoy), target];
    doc.body.append(doc.element("h2", {}, "Real heading"), ...local);
    assert.equal(headingFor(doc, target), "Real heading", kind);
  }
});

test("a heading several levels down inside an earlier sibling is found", () => {
  const doc = new FakeDocument();
  const block = doc.element("div", {}, "The block the reviewer clicked.");
  doc.body.append(doc.element("div", {}, doc.element("div", {}, doc.element("h3", {}, "Treatment two"))), block);
  assert.equal(headingFor(doc, block), "Treatment two");
});

test("the element's own heading is its content, not its context", () => {
  const doc = new FakeDocument();
  const block = doc.element("div", {}, doc.element("h2", {}, "Blog"), doc.element("p", {}, "Words."));
  doc.body.append(block);
  assert.equal(headingFor(doc, block), null);
});
