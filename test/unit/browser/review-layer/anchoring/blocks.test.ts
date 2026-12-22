/*
 * read-when: Changing src/browser/review-layer/anchoring/blocks.ts, or when one of these tests fails.
 * not-for: The same walk in a real browser, compared with the string reader; see test/browser/blocks_kernel.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTAINER_TAGS,
  canHoldRun,
  hostFor,
  insertPointAfter,
  isContainerAnchor,
  leafWalk,
  runClashFor,
  runElementsFor,
  startPointIn
} from "../../../../../src/browser/review-layer/anchoring/blocks.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement, FakeNode } from "../support/fake-page.ts";

const LONG = "We stopped measuring motion and started measuring outcomes.";

function words(found: readonly FakeElement[]): string[] {
  return found.map((el) => el.tagName.toLowerCase() + ": " + el.textContent);
}

export function domTypesFit(root: Element, doc: Document): void {
  const found: Element[] = leafWalk(root, insertPointAfter(root));
  const host: Node | null = hostFor(root);
  startPointIn(root);
  canHoldRun(root);
  runClashFor(null, doc, root);
  runElementsFor(null, doc, found[0] ?? root);
  isContainerAnchor(host instanceof Element ? host : root);
}

test("the leaves come in document order, and a list is one leaf", () => {
  const doc = new FakeDocument();
  doc.body.append(
    doc.element("div", {},
      doc.element("h2", {}, "Title"),
      doc.element("section", {}, doc.element("p", {}, "one"), doc.element("ul", {}, doc.element("li", {}, "a"), doc.element("li", {}, "b")))
    ),
    doc.element("span", {}, "loose words"),
    doc.element("blockquote", {}, "quoted ", doc.element("em", {}, "words"))
  );
  assert.deepEqual(words(leafWalk(doc.body)), ["h2: Title", "p: one", "ul: ab", "blockquote: quoted words"]);
  assert.deepEqual(leafWalk<FakeNode, FakeElement>(null), []);
});

test("what is not content, the file title and wordless leaves are left out, and the root is not a candidate", () => {
  const doc = new FakeDocument();
  const root = doc.element("p", {},
    doc.element("script", {}, "p"),
    doc.element("head", {}, doc.element("p", {}, "head words")),
    doc.element("div", { "data-lahe": "chrome" }, doc.element("p", {}, "chrome words")),
    doc.element("div", { id: "lahe-surface-root" }, doc.element("p", {}, "overlay words")),
    doc.element("h1", { "data-lahe-file-title": "file-name" }, "notes.md"),
    doc.element("p", {}, "  "),
    doc.element("p", {}, "kept")
  );
  doc.body.append(root);
  assert.deepEqual(words(leafWalk(root)), ["p: kept"]);
});

test("a block holding only what is not content is still a leaf", () => {
  const doc = new FakeDocument();
  doc.body.append(doc.element("div", {}, "words ", doc.element("template", {}, doc.element("p", {}, "no"))));
  assert.deepEqual(leafWalk(doc.body).map((el) => el.tagName), ["DIV"]);
});

test("from a point, only the leaves that start after it", () => {
  const doc = new FakeDocument();
  const one = doc.element("p", {}, "one");
  const two = doc.element("p", {}, "two");
  const inner = doc.element("div", {}, one, two);
  const three = doc.element("p", {}, "three");
  doc.body.append(inner, three);
  assert.deepEqual(words(leafWalk(doc.body, { parent: inner, before: two })), ["p: two", "p: three"]);
  assert.deepEqual(words(leafWalk(doc.body, { parent: inner, before: null })), ["p: three"]);
  assert.deepEqual(words(leafWalk(doc.body, { parent: inner, before: three })), ["p: three"]);
  assert.deepEqual(words(leafWalk(doc.body, { parent: null, before: two })), ["p: one", "p: two", "p: three"]);
});

test("the insert point is after the anchor, or after a wrapper holding only it and inline chrome", () => {
  const doc = new FakeDocument();
  const h2 = doc.element("h2", {}, "Heading");
  const head = doc.element("div", {}, " ", doc.comment("c"), doc.element("span", {}, "Section 1"), h2);
  const after = doc.element("p", {}, "after");
  const section = doc.element("section", {}, head, after);
  doc.body.append(section);
  assert.deepEqual(insertPointAfter(h2), { parent: section, before: after });
  assert.deepEqual(insertPointAfter(after), { parent: section, before: null });
});

test("a wrapper with words, a block or an element holding a block beside the anchor is not chrome", () => {
  const doc = new FakeDocument();
  for (const sibling of ["loose words", doc.element("p", {}, "x"), doc.element("span", {}, doc.element("div", {}))]) {
    const h2 = doc.element("h2", {}, "Heading");
    const wrapper = doc.element("div", {}, doc.element("span", {}, "label"), sibling, h2);
    doc.body.append(wrapper);
    assert.equal(insertPointAfter(h2).parent, wrapper);
  }
});

test("body and main are never wrappers, and neither is a parent with nothing but whitespace beside the anchor", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "x");
  const main = doc.element("main", {}, doc.element("span", {}, "label"), p);
  const alone = doc.element("p", {}, "y");
  const box = doc.element("div", {}, " ", alone);
  doc.body.append(main, box);
  assert.equal(insertPointAfter(p).parent, main);
  assert.equal(insertPointAfter(alone).parent, box);
});

test("the start of a container is after comments, whitespace, chrome, the file title and the hero that holds only it", () => {
  const doc = new FakeDocument();
  const first = doc.element("p", {}, "first");
  const main = doc.element("main", {},
    "\n  ",
    doc.comment("x"),
    doc.element("style", {}, "p{}"),
    doc.element("h1", { "data-lahe-file-title": "file-name" }, "notes.md"),
    doc.element("header", {}, " ", doc.element("h1", { "data-lahe-file-title": "file-name" }, "notes.md"), doc.element("span", {})),
    first
  );
  doc.body.append(main);
  assert.deepEqual(startPointIn(main), { parent: main, before: first });
});

test("a header with words beside the title, or without the title, is content, and an empty container has no before", () => {
  const doc = new FakeDocument();
  const worded = doc.element("header", {}, doc.element("h1", { "data-lahe-file-title": "file-name" }, "n"), doc.element("p", {}, "words"));
  const untitled = doc.element("header", {}, doc.element("span", {}));
  const inline = doc.element("span", {}, doc.element("h1", { "data-lahe-file-title": "file-name" }, "n"));
  for (const child of [worded, untitled, inline]) {
    const main = doc.element("main", {}, child);
    assert.equal(startPointIn(main).before, child);
  }
  const empty = doc.element("main", {}, " ");
  assert.equal(startPointIn(empty).before, null);
});

test("main and body are the containers, and the host follows the anchor or the placement", () => {
  const doc = new FakeDocument();
  const h2 = doc.element("h2", {}, "Heading");
  const section = doc.element("section", {}, doc.element("div", {}, doc.element("span", {}, "label"), h2));
  const main = doc.element("main", {}, section);
  doc.body.append(main);
  assert.deepEqual(CONTAINER_TAGS, ["main", "body"]);
  assert.equal(isContainerAnchor(main), true);
  assert.equal(isContainerAnchor(doc.body), true);
  assert.equal(isContainerAnchor(section), false);
  assert.equal(isContainerAnchor(null), false);
  assert.equal(hostFor(main), main);
  assert.equal(hostFor(h2, "start_of_container"), h2);
  assert.equal(hostFor(h2), section);
  assert.equal(hostFor(h2, "after_anchor"), section);
});

test("a run cannot be held in cells, captions, terms, or under tables and lists", () => {
  const doc = new FakeDocument();
  const inside = (hostTag: string, anchorTag: string): boolean => {
    const anchor = doc.element(anchorTag, {}, "x");
    doc.body.append(doc.element(hostTag, {}, anchor));
    return canHoldRun(anchor);
  };
  for (const tag of ["td", "th", "dt", "dd", "figcaption"]) {
    assert.equal(inside("div", tag), false, tag + " as anchor");
    assert.equal(inside(tag, "p"), false, tag + " as host");
  }
  for (const tag of ["tr", "tbody", "thead", "tfoot", "table", "dl", "ul", "ol"]) assert.equal(inside(tag, "p"), false, tag);
  assert.equal(inside("article", "p"), true);
  assert.equal(canHoldRun<FakeNode, FakeElement>(null), false);
  assert.equal(canHoldRun(doc.element("p", {}, "detached")), false);
});

function article(): { doc: FakeDocument; anchor: FakeElement; first: FakeElement; second: FakeElement } {
  const doc = new FakeDocument();
  const anchor = doc.element("h2", {}, "Heading");
  const first = doc.element("p", {}, LONG);
  const second = doc.element("p", {}, "A second paragraph.");
  doc.body.append(doc.element("p", {}, "before"), anchor, first, second);
  return { doc, anchor, first, second };
}

test("a record's run is matched over the leaves after the insert point", () => {
  const { doc, anchor, first, second } = article();
  const record = {
    new_blocks: [
      { tag: "p", html: LONG },
      { tag: "p", html: "A second paragraph." },
      { tag: "p", html: "Never placed." }
    ]
  };
  const found = runElementsFor(record, doc, anchor);
  assert.deepEqual(found.start, { parent: doc.body, before: first });
  assert.deepEqual(found.blocks.map((b) => [b.index, b.status]), [[0, "whole"], [1, "whole"], [2, "missing"]]);
  assert.equal(found.blocks[0]?.elements[0], first);
  assert.equal(found.blocks[1]?.elements[0], second);
  assert.deepEqual(found.blocks[2]?.elements, []);
});

test("a block the page split names every element it covers, and the anchor's document is used when none is given", () => {
  const { doc, anchor, first, second } = article();
  const found = runElementsFor({ new_blocks: [{ tag: "p", html: LONG + " A second paragraph." }] }, null, anchor);
  assert.equal(found.blocks[0]?.status, "split");
  assert.deepEqual(found.blocks[0].elements, [first, second]);
  assert.equal(found.start.parent, doc.body);
});

test("a start-of-container record starts inside the container, and a take-back reads remove_blocks", () => {
  const { doc, first } = article();
  const found = runElementsFor(
    { placement: "start_of_container", new_blocks: [], remove_blocks: [{ tag: "p", html: LONG }] },
    doc,
    doc.body
  );
  assert.equal(found.start.parent, doc.body);
  assert.equal(found.start.before, doc.body.firstChild);
  assert.equal(found.blocks[0]?.elements[0], first);
});

test("no record reads as an empty list after the anchor", () => {
  const { doc, anchor, first } = article();
  assert.deepEqual(runElementsFor(null, doc, anchor), { start: { parent: doc.body, before: first }, blocks: [] });
});

test("a clash names the leaf that holds a run block's words and more", () => {
  const { doc, anchor, first } = article();
  first.append(" Then the agent wrote on.");
  const record = { new_blocks: [{ tag: "p", html: LONG }] };
  assert.deepEqual(runClashFor(record, doc, anchor), { index: 0, blocks: 1, element: first });
  assert.equal(runClashFor({ ...record, remove_blocks: [{ tag: "p", html: LONG }] }, doc, anchor), null);
  assert.equal(runClashFor({ new_blocks: [{ tag: "p", html: "A second paragraph." }] }, doc, anchor), null);
  assert.equal(runClashFor(null, doc, anchor), null);
});
