/*
 * read-when: A test of how much an element looks like a saved one fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { bestGuess } from "../../../../../src/browser/review-layer/anchoring/pointing.ts";
import { likenessOf, looksOn, pointsOfLook, TEXT_POINTS } from "../../../../../src/browser/review-layer/anchoring/likeness.ts";
import type { Look } from "../../../../../src/browser/review-layer/anchoring/likeness.ts";
import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { pageReadingOf, withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import { readIdentity } from "../../../../../src/browser/review-layer/anchoring/saved-identity.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

function lookOf(doc: FakeDocument, element: FakeElement): { look: Look; reading: ReturnType<typeof readPage> } {
  const reading = readPage(doc.body);
  const look = looksOn(reading).find((each) => each.elements.includes(element));
  assert.ok(look, "no look holds the element");
  return { look, reading };
}

test("each signal is worth its points, and only those that gave points are named, in order", () => {
  const doc = new FakeDocument();
  const target = doc.element("p", { "data-review-region": " the  door ", id: "door", class: "pill lahe-x" }, "words here");
  doc.body.append(
    doc.element("h2", {}, "Doors"),
    doc.element("div", { class: "grid" }, doc.element("p", {}, "the text before"), target, doc.element("p", {}, "the text after"))
  );
  const { look, reading } = lookOf(doc, target);
  const saved = readIdentity({
    attr: "the door",
    heading: "Doors",
    prefix: "text before",
    suffix: "the text after and more",
    fingerprint: { tag: "p", element_id: "door", classes: ["pill"], chain: [{ tag: "div", classes: ["grid"] }, { tag: "body", classes: [] }] }
  });

  assert.equal(pointsOfLook(saved, look), 100 + 90 + 40 + 23 + 5, "a level with no classes on a side gives 0.5");
  const likeness = likenessOf(reading, saved, look, target);
  assert.equal(likeness.score, 100 + 90 + 40 + 23 + 15 + 15 + 10 + 5);
  assert.deepEqual(likeness.reasons, [
    "author region name",
    "id",
    "classes",
    "parents",
    "text before",
    "text after",
    "under the same heading",
    "same kind of element"
  ]);
  assert.equal(TEXT_POINTS, 15 + 15 + 10);

  const other = readIdentity({ attr: "  ", heading: "doors", fingerprint: { tag: "li", element_id: "Door", classes: ["pill"] } });
  assert.equal(pointsOfLook(other, look), 40);
  assert.deepEqual(likenessOf(reading, other, look, target).reasons, ["classes"]);
});

test("shared classes are divided by all the classes of either side", () => {
  const doc = new FakeDocument();
  const target = doc.element("p", { class: "a b c" }, "x");
  doc.body.append(target);
  const { look } = lookOf(doc, target);
  const points = (classes: readonly string[]): number => pointsOfLook(readIdentity({ fingerprint: { classes } }), look);
  assert.equal(points(["a"]), Math.round(40 / 3));
  assert.equal(points(["a", "b", "c"]), 40);
  assert.equal(points(["a", "d"]), 10);
  assert.equal(points([]), 0);
});

test("parents are compared level by level, and divided by the saved chain's length", () => {
  const doc = new FakeDocument();
  const target = doc.element("p", {}, "x");
  doc.body.append(doc.element("section", { class: "s t" }, doc.element("div", { class: "box" }, target)));
  const { look } = lookOf(doc, target);
  const points = (chain: unknown): number => pointsOfLook(readIdentity({ fingerprint: { chain } }), look);
  const div = { tag: "div", classes: ["box"] };
  const halfSection = { tag: "section", classes: ["s"] };
  assert.equal(points([div, { tag: "section", classes: ["s", "t"] }, { tag: "body" }]), Math.round((30 * (1 + 1 + 0.5)) / 3));
  assert.equal(points([div]), 30);
  assert.equal(points([halfSection]), 0, "a different tag at a level gives nothing");
  assert.equal(points([div, halfSection]), Math.round((30 * (1 + 0.75)) / 2));
  assert.equal(points([div, null, null, null, null, null]), Math.round(30 / 6), "divided by the saved length");
});

test("text around agrees when neither side is blank and one holds the other, cut to the saved length", () => {
  const doc = new FakeDocument();
  const [first, middle, last] = ["alpha beta gamma", "middle words", "delta epsilon"].map((text) => doc.element("p", {}, text));
  assert.ok(first && middle && last);
  doc.body.append(first, middle, last);
  const { look, reading } = lookOf(doc, middle);
  const reasons = (stored: object): readonly string[] => likenessOf(reading, readIdentity(stored), look, middle).reasons;
  assert.deepEqual(reasons({ prefix: "beta gamma", suffix: "delta" }), ["text before", "text after"]);
  assert.deepEqual(reasons({ prefix: "a longer text ending in alpha beta gamma" }), ["text before"]);
  assert.deepEqual(reasons({ prefix: "  ", suffix: "" }), []);
  assert.deepEqual(reasons({ prefix: "nothing alike here" }), []);
  const edge = lookOf(doc, first);
  assert.deepEqual(likenessOf(edge.reading, readIdentity({ prefix: "anything" }), edge.look, first).reasons, []);
});

test("alike elements are one look, and are read once however many guesses ask", () => {
  const doc = new FakeDocument().withWindow();
  const rows = [...Array(50).keys()].map((i) => doc.element("li", { class: "row" }, "row " + String(i)));
  doc.body.append(doc.element("ul", {}, ...rows), doc.element("p", { class: "row" }, "other"));
  withPageReading(doc, () => {
    const looks = looksOn(pageReadingOf(doc.body));
    assert.equal(looks.length, 3);
    assert.deepEqual(looks.map((look) => look.elements.length).sort((a, b) => a - b), [1, 1, 50]);
    const reads = doc.pageCalls(() => {
      assert.equal(looksOn(pageReadingOf(doc.body)), looks);
    });
    assert.equal(reads, 0);
  });
});

function watched(element: FakeElement): () => boolean {
  let read = false;
  Object.defineProperty(element, "firstChild", {
    get: () => {
      read = true;
      return element.childNodes[0] ?? null;
    }
  });
  return () => read;
}

function letters(count: number): readonly string[] {
  return [...Array(count).keys()].map((i) => "c" + String(i));
}

test("text is compared only once some look has 15 points", () => {
  const compared = (shared: number, saved: number): boolean => {
    const doc = new FakeDocument();
    const sibling = doc.element("h6", {}, "beside");
    doc.body.append(doc.element("p", { class: letters(shared).join(" ") }, "one"), sibling);
    const read = watched(sibling);
    assert.deepEqual(bestGuess({ prefix: "x", suffix: "beside", fingerprint: { classes: letters(saved) } }, doc), { element: null });
    return read();
  };
  assert.equal(compared(5, 14), false, "14 points");
  assert.equal(compared(3, 8), true, "15 points");
});

test("a look 60 or more below the best is never compared, and one point less is", () => {
  const compared = (levels: number): boolean => {
    const doc = new FakeDocument();
    const named = doc.element("p", { "data-review-region": "door" }, "a");
    const section = doc.element("section", {}, named, doc.element("p", {}, "z"));
    const sibling = doc.element("h6", {}, "beside");
    const other = doc.element("p", { class: "pill" }, "b");
    doc.body.append(section, doc.element("div", {}, other, sibling));
    const read = watched(sibling);
    const chain = [{ tag: "div", classes: ["gone"] }, ...Array.from({ length: levels - 1 }, () => ({ tag: "nav" }))];
    bestGuess({ attr: "door", suffix: "z", fingerprint: { tag: "p", classes: ["pill"], chain: levels > 0 ? chain : [] } }, doc);
    return read();
  };
  assert.equal(compared(0), false, "45 points against 105");
  assert.equal(compared(15), true, "46 points against 105");
});
