/*
 * read-when: Changing what a new comment or edit saves about where it belongs, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import { mint } from "../../../../../src/browser/review-layer/anchoring/mint-reference.ts";
import { lostFromMint } from "../../../../../src/browser/review-layer/anchoring/regions.ts";
import { ORIGINAL, REFERENCE } from "../../../../support/data/uniqueness-corpus.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";
import { article, at, pageOf } from "./support-pages.ts";

const FIELDS = [
  "id", "probe", "probe_kind", "prefix", "suffix", "path", "heading", "attr", "minted_at", "stamp", "where",
  "ordinal", "text_unique", "not_unique_reason", "context_level", "fingerprint", "ok", "failure"
];
const REPEATED = "Warm up for ten minutes";

test("the reference holds these fields in this order, and a mint always gives one", () => {
  const page = pageOf(ORIGINAL);
  const ref = mint({ element: at(page, 1), root: page.doc.body });
  assert.deepEqual(Object.keys(ref), FIELDS);
  assert.match(ref.id, /^ref_[0-9a-f]+$/);
  assert.equal(ref.ok, true);
  assert.equal(ref.failure, null);
  assert.ok(!Number.isNaN(Date.parse(ref.minted_at)));
});

test("an element keeps its stamp, gets one when it has none, and the stamp is on it before the page is read", () => {
  const page = pageOf(ORIGINAL);
  const element = at(page, 1);
  const ref = mint({ element, root: page.doc.body });
  assert.match(ref.stamp ?? "", /^e[0-9a-z]+$/);
  assert.equal(element.getAttribute("data-lahe-id"), ref.stamp);
  assert.equal(mint({ element, root: page.doc.body }).stamp, ref.stamp);
});

test("an element that cannot take an attribute, or refuses it, gets no stamp", () => {
  const page = pageOf(["x"]);
  const element = at(page, 0);
  const unwritable = { tagName: "P", localName: "p", textContent: "x", nodeType: 1, parentElement: null, children: [], childNodes: [], attributes: [], ownerDocument: element.ownerDocument, getAttribute: () => null };
  assert.equal(mint({ element: unwritable, root: unwritable }).stamp, null);
  const throwing = { ...unwritable, setAttribute: (): void => { throw new Error("read only"); } };
  assert.equal(mint({ element: throwing, root: throwing }).stamp, null);
});

test("the words and one whole sibling each side are stored for a unique region", () => {
  const page = pageOf(ORIGINAL);
  const ref = mint({ element: at(page, 1), root: page.doc.body });
  assert.equal(ref.probe, REFERENCE.probe);
  assert.equal(ref.probe_kind, "text");
  assert.equal(ref.prefix, REFERENCE.prefix);
  assert.equal(ref.suffix, REFERENCE.suffix);
  assert.equal(ref.context_level, 0);
  assert.equal(ref.text_unique, true);
  assert.equal(ref.not_unique_reason, null);
});

test("widening goes by whole sibling elements, outward from the region", () => {
  const page = pageOf([
    "Opening note for the first copy.", "Shared line above.", "The repeated region.", "Shared line below.",
    "Opening note for the second copy.", "Shared line above.", "The repeated region.", "Shared line below."
  ]);
  const ref = mint({ element: at(page, 2), root: page.doc.body });
  assert.equal(ref.prefix, "Opening note for the first copy. Shared line above.");
  assert.equal(resolve({ ...ref, stamp: null }, page.doc.body).element, at(page, 2));
});

test("widening runs out, and the reference is kept with what words could not do said", () => {
  const doc = new FakeDocument();
  const items = [1, 2, 3].map(() => doc.element("li", {}, REPEATED));
  doc.body.append(doc.element("ul", {}, ...items), doc.element("p", {}, "A paragraph outside the list."));
  const ref = mint({ element: items[0] ?? doc.body, root: doc.body });
  assert.equal(ref.ok, true);
  assert.equal(ref.text_unique, false);
  assert.equal(ref.not_unique_reason, "not_unique_in_containing_block");
  assert.equal(ref.context_level, 0);
  const got = resolve({ ...ref, stamp: null }, doc.body);
  assert.equal(got.element, null);
  assert.equal(got.failureCode, "ANCHOR_AMBIGUOUS");
  assert.notEqual(lostFromMint({ ...ref, stamp: null }), null);
});

test("a region with no words and nothing else to say is captured, and says text will not find it", () => {
  const doc = new FakeDocument();
  const empty = doc.element("p", {}, "   ");
  const orphan = doc.element("img");
  doc.body.append(empty, doc.element("p", {}, "Something else."), orphan);
  for (const element of [empty, orphan]) {
    const ref = mint({ element, root: doc.body });
    assert.equal(ref.ok, true);
    assert.equal(ref.probe, "");
    assert.equal(ref.probe_kind, "element");
    assert.equal(ref.text_unique, false);
    assert.equal(ref.not_unique_reason, "not_found_in_root");
    assert.equal(lostFromMint({ ...ref, stamp: null })?.code, "ANCHOR_NO_TEXT_MATCH");
  }
});

test("an image mints from its src, and a drawing by its own signature even with words inside", () => {
  const doc = new FakeDocument();
  const image = doc.element("img", { src: "logo-square-b@2x.png", alt: "Square badge" });
  const chart = doc.element("svg", {}, doc.element("title", {}, "Revenue by quarter"), doc.element("text", {}, "Q1"));
  const p = doc.element("p", {}, "Read the chart.");
  doc.body.append(p, image, chart);
  const fromImage = mint({ element: image, root: doc.body });
  assert.equal(fromImage.probe_kind, "element");
  assert.match(fromImage.probe, /logo-square-b@2x\.png/);
  assert.equal(lostFromMint(fromImage), null);
  const fromChart = mint({ element: chart, root: doc.body });
  assert.equal(fromChart.probe_kind, "element");
  assert.match(fromChart.probe, /Revenue by quarter/);
  assert.equal(resolve({ ...fromChart, stamp: null }, doc.body).element, chart);
  const fromText = mint({ element: p, root: doc.body });
  assert.equal(fromText.probe, "Read the chart.");
  assert.doesNotMatch(fromText.suffix, /Revenue/);
});

test("a p whose only child is an em mints as unique", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, doc.element("em", {}, "A"));
  doc.body.append(doc.element("p", {}, "above"), p, doc.element("p", {}, "below"));
  assert.equal(mint({ element: p, root: doc.body }).text_unique, true);
});

test("a div holding only a div with the same words is saved as not found, and the stamp still finds it", () => {
  const doc = new FakeDocument();
  const outer = doc.element("div", {}, doc.element("div", {}, "only words"));
  doc.body.append(outer, doc.element("p", {}, "beside"));
  const ref = mint({ element: outer, root: doc.body });
  assert.equal(ref.not_unique_reason, "not_found_in_root");
  assert.equal(resolve(ref, doc.body).element, outer);
});

test("where, which twin and the ordinal of the twins", () => {
  const doc = new FakeDocument();
  const wrap = doc.element("div", { class: "wrap" }, "words");
  doc.body.append(doc.element("main", {}, doc.element("section", { id: "t6", class: "tcase" }, doc.element("div", { class: "state" }, wrap))));
  assert.equal(mint({ element: wrap, root: doc.body }).where, "main > section#t6.tcase > div.state > div.wrap");

  const other = new FakeDocument();
  const rows = ["same", "same", "odd", "same"].map((text) => other.element("p", { class: "row" }, text));
  other.body.append(other.element("main", {}, ...rows));
  const ordinal = (i: number): unknown => mint({ element: rows[i] ?? other.body, root: other.body }).ordinal;
  assert.deepEqual(ordinal(0), { index: 1, of: 3 });
  assert.deepEqual(ordinal(3), { index: 3, of: 3 });
  assert.deepEqual(ordinal(2), { index: 1, of: 1 });
  assert.equal(mint({ element: other.body, root: other.body }).where, "body");
  const region = other.element("section", { id: "s" });
  other.body.append(region);
  assert.equal(mint({ element: region, root: region }).where, "body > section#s", "the scope names its parent too");
});

test("twins across separate wrappers that where describes alike count together", () => {
  const doc = new FakeDocument();
  const icons = [1, 2, 3].map(() => doc.element("svg"));
  doc.body.append(
    ...icons.map((icon, i) => doc.element("div", { class: "panel" }, doc.element("div", { class: "ic" }, icon), doc.element("h4", {}, "Panel " + String(i))))
  );
  const ref = mint({ element: icons[1] ?? doc.body, root: doc.body });
  assert.equal(ref.where, "div.panel > div.ic > svg");
  assert.deepEqual(ref.ordinal, { index: 2, of: 3 });
});

function card(doc: FakeDocument, name: string): { card: FakeElement; approve: FakeElement } {
  const approve = doc.element("span", { class: "decide" }, "Approve");
  const made = doc.element("article", { class: "card" },
    doc.element("div", { class: "card__file" }, name),
    doc.element("div", { class: "card__decide" },
      approve, doc.element("span", {}, " / "), doc.element("span", { class: "decide" }, "Deny"),
      doc.element("span", {}, " / "), doc.element("span", { class: "decide" }, "Discuss")
    )
  );
  return { card: made, approve };
}

function cardWall(names: readonly string[]): { doc: FakeDocument; approves: FakeElement[] } {
  const doc = new FakeDocument();
  const cards = names.map((name) => card(doc, name));
  doc.body.append(doc.element("main", {}, doc.element("section", {}, ...cards.map((c) => c.card))));
  return { doc, approves: cards.map((c) => c.approve) };
}

const LESSONS = [...Array(73).keys()].map((i) => "lesson-" + String(i) + ".md");

test("a comment on one of 73 identical Approve buttons knows which card it was on", () => {
  const wall = cardWall(LESSONS);
  const ref = mint({ element: wall.approves[39] ?? wall.doc.body, root: wall.doc.body });
  assert.ok(ref.context_level > 0, "it had to climb");
  assert.match(ref.prefix + ref.suffix, /lesson-39\.md/);
  const again = cardWall(LESSONS);
  assert.equal(resolve({ ...ref, stamp: null }, again.doc.body).element, again.approves[39]);
});

test("identical cards with nothing to tell them apart are refused rather than guessed", () => {
  const wall = cardWall([...Array(6).keys()].map(() => "the same name.md"));
  const ref = mint({ element: wall.approves[2] ?? wall.doc.body, root: wall.doc.body });
  assert.equal(ref.ok, true);
  assert.equal(ref.text_unique, false);
  assert.equal(resolve({ ...ref, stamp: null }, wall.doc.body).element, null);
});

function appendix(n: number): string {
  return "Appendix " + String(n) + ": " + [...Array(400).keys()].map((i) => "appendix" + String(n) + "word" + String(i)).join(" ");
}

test("a region the words cannot find keeps its nearest neighbours, not the rest of the page", () => {
  const doc = new FakeDocument();
  const label = doc.element("span", {}, "Draft generated");
  const pre = doc.element("pre", { class: "mermaid" }, doc.element("svg", { "aria-label": "Draft flow" }, doc.element("g", {}, label)));
  doc.body.append(
    doc.element("section", {}, doc.element("p", {}, "The paragraph before the diagram."), pre, doc.element("p", {}, "The paragraph after the diagram.")),
    doc.element("section", {}, doc.element("p", {}, appendix(1))),
    doc.element("section", {}, doc.element("p", {}, appendix(2)))
  );
  const ref = mint({ element: label, root: doc.body });
  assert.equal(ref.text_unique, false);
  assert.equal(ref.context_level, 0);
  assert.doesNotMatch(ref.prefix + ref.suffix, /Appendix/);
});

test("a region that is not unique anywhere stores one whole sibling from its own ring", () => {
  const doc = new FakeDocument();
  const items = [1, 2, 3].map(() => doc.element("li", {}, "Approve / Deny / Discuss"));
  doc.body.append(
    doc.element("section", {}, doc.element("ul", {}, ...items)),
    doc.element("section", {}, doc.element("p", {}, appendix(1)))
  );
  const ref = mint({ element: items[0] ?? doc.body, root: doc.body });
  assert.equal(ref.text_unique, false);
  assert.equal(ref.context_level, 0);
  assert.equal(ref.suffix, "Approve / Deny / Discuss");
});

test("a unique passage between two others stores only its neighbours", () => {
  const page = article(["one", "two", "three"]);
  const ref = mint({ element: at(page, 1), root: page.doc.body });
  assert.equal(ref.prefix, "one");
  assert.equal(ref.suffix, "three");
});

function getAttributes(doc: FakeDocument, run: () => void): number {
  const before = doc.calls.getAttribute;
  run();
  return doc.calls.getAttribute - before;
}

test("a mint reads at most twelve attributes for every element of the page", () => {
  const wall = cardWall(LESSONS);
  const elements = 73 * 8 + 3;
  const calls = getAttributes(wall.doc, () => { mint({ element: wall.approves[39] ?? wall.doc.body, root: wall.doc.body }); });
  assert.ok(calls <= 12 * elements, String(calls) + " for " + String(elements));
});

test("a mint among identical rows reads in proportion to the rows", () => {
  const cost = (count: number): number => {
    const doc = new FakeDocument();
    const rows = [...Array(count).keys()].map(() => doc.element("li", { class: "row" }, "Approve / Deny"));
    doc.body.append(doc.element("ul", {}, ...rows));
    const calls = getAttributes(doc, () => {
      assert.equal(mint({ element: rows[count >> 1] ?? doc.body, root: doc.body }).text_unique, false);
    });
    assert.ok(calls <= 12 * (count + 2), String(calls) + " for " + String(count));
    return calls;
  };
  const small = cost(400);
  const large = cost(1600);
  assert.ok(large <= small * 4.5, String(small) + " then " + String(large));
});

function identicalWall(doc: FakeDocument, depth: number, breadth: number, targets: FakeElement[]): FakeElement {
  if (depth === 0) {
    const target = doc.element("span", { class: "decide" }, "Approve");
    targets.push(target);
    return doc.element("div", { class: "row" }, target, doc.element("span", {}, " / "), doc.element("span", {}, "Deny"));
  }
  return doc.element("div", { class: "wrap" },
    ...[...Array(breadth).keys()].map(() =>
      doc.element("section", { class: "group" }, doc.element("h3", {}, "the same label"), identicalWall(doc, depth - 1, breadth, targets))
    )
  );
}

test("625 identical leaves four levels deep are refused without reading the page over and over", () => {
  const doc = new FakeDocument();
  const targets: FakeElement[] = [];
  doc.body.append(doc.element("main", {}, identicalWall(doc, 4, 5, targets)));
  assert.equal(targets.length, 625);
  const elements = doc.body.querySelectorAll("div").length * 3 + 625 * 3;
  const calls = getAttributes(doc, () => {
    const ref = mint({ element: targets[312] ?? doc.body, root: doc.body });
    assert.equal(ref.text_unique, false);
    assert.equal(ref.not_unique_reason, "not_unique_in_containing_block");
  });
  assert.ok(calls <= 12 * elements, String(calls) + " for " + String(elements));
});
