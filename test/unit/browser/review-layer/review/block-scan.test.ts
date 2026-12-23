/*
 * read-when: Changing what counts as one block of the page, or when one of these tests fails.
 * not-for: How a change of those blocks is told; see changed-blocks.test.ts.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_BLOCKS_SCANNED,
  MAX_TAGS_SCANNED,
  blockCandidates,
  blockTextsIn,
  createPathReader,
  isInsideMirror,
  isTooLongToScan,
  isVisuallyHidden
} from "../../../../../src/browser/review-layer/review/reload/block-scan.ts";
import type { PageBlock } from "../../../../../src/browser/review-layer/review/reload/block-scan.ts";
import { TreeDocument } from "./fake-tree.ts";
import type { TreeElement } from "./fake-tree.ts";

export function domTypesFit(doc: Document): PageBlock[] {
  createPathReader()(doc.body);
  isInsideMirror(doc.body);
  isVisuallyHidden(doc.body);
  return blockCandidates(doc);
}

function seeded(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
}

const TAGS = ["DIV", "P", "SECTION", "LI", "SPAN", "UL"];
const WORDS = ["", "", " alpha ", "beta  gamma", "\n", "delta"];
const ATTRIBUTES: readonly Readonly<Record<string, string>>[] = [
  {},
  {},
  {},
  {},
  {},
  {},
  { "aria-live": "polite" },
  { role: "STATUS" },
  { role: "main" },
  { "data-lahe": "chrome" },
  { hidden: "" }
];

function randomTree(pick: (n: number) => number): TreeDocument {
  const doc = new TreeDocument();
  const grow = (parent: TreeElement, depth: number): void => {
    for (let i = pick(depth > 3 ? 1 : 5); i > 0; i -= 1) {
      const child = doc.element(TAGS[pick(TAGS.length)] ?? "P", WORDS[pick(WORDS.length)], ATTRIBUTES[pick(ATTRIBUTES.length)]);
      parent.add(child);
      grow(child, depth + 1);
    }
  };
  grow(doc.body, 0);
  return doc;
}

const BLOCKS = new Set(["DIV", "P", "SECTION", "LI"]);

function words(el: TreeElement): string {
  return el.allWords().replace(/\s+/g, " ").trim();
}

function hasUp(el: TreeElement, test: (node: TreeElement) => boolean): boolean {
  return test(el) || (el.parentNode !== null && hasUp(el.parentNode, test));
}

function counts(el: TreeElement): boolean {
  if (!BLOCKS.has(el.tagName) || words(el) === "") return false;
  if (hasUp(el, (node) => node.getAttribute("data-lahe") === "chrome")) return false;
  return !hasUp(el, (node) => node.has("aria-live") || node.getAttribute("role")?.toLowerCase() === "status");
}

test("on random trees the blocks are those with words and no block with words inside them", () => {
  const pick = seeded(7);
  for (let tree = 0; tree < 400; tree += 1) {
    const doc = randomTree(pick);
    const expected = doc.body
      .under()
      .filter((el) => counts(el) && !el.under().some(counts))
      .map((el) => ({ el, text: words(el) }));
    assert.deepEqual(blockCandidates(doc), expected, "tree " + String(tree));
  }
});

function wrapped(sections: number): TreeDocument {
  const doc = new TreeDocument();
  for (let i = 0; i < sections; i += 1) {
    doc.body.add(doc.element("section").add(doc.element("div").add(doc.element("p", "words " + String(i)))));
  }
  return doc;
}

test("only the leaf blocks' words are read, at any size, and attributes in proportion to the tags", () => {
  const readsAt = (sections: number): { text: number; attribute: number } => {
    const doc = wrapped(sections);
    assert.equal(blockTextsIn(doc).length, sections);
    return doc.reads;
  };
  const small = readsAt(100);
  const large = readsAt(1000);
  assert.equal(small.text, 100);
  assert.equal(large.text, 1000);
  assert.equal(large.attribute, small.attribute * 10);
});

test("a list is cut one past the cap, so a caller can see that the page is over it", () => {
  const doc = new TreeDocument().paragraphs(...[...Array(MAX_BLOCKS_SCANNED + 10).keys()].map((i) => "p" + String(i)));
  const found = blockCandidates(doc);
  assert.equal(found.length, MAX_BLOCKS_SCANNED + 1);
  assert.equal(found[0]?.text, "p0");
  assert.equal(found[MAX_BLOCKS_SCANNED]?.text, "p" + String(MAX_BLOCKS_SCANNED));
});

test("nothing is scanned past the cap on tags, and a container cut there is not taken for a leaf", () => {
  const doc = new TreeDocument();
  doc.paragraphs(...Array.from({ length: MAX_TAGS_SCANNED - 1 }, () => ""));
  const cut = doc.element("div", "own").add(doc.element("p", "inside"));
  doc.body.add(cut, doc.element("p", "after"));
  assert.deepEqual(blockTextsIn(doc), []);
  assert.equal(doc.reads.text, MAX_TAGS_SCANNED - 1);
  assert.equal(isTooLongToScan(doc), true);
  assert.equal(isTooLongToScan(wrapped(3)), false);
});

test("no document, and one that refuses to be asked, have no blocks", () => {
  assert.deepEqual(blockCandidates(null), []);
  assert.deepEqual(blockTextsIn(undefined), []);
  const refusing = {
    querySelectorAll: (): TreeElement[] => {
      throw new Error("no");
    }
  };
  assert.deepEqual(blockCandidates(refusing), []);
});

test("a block inside a live region is a copy, and an off-screen slide is not", () => {
  const doc = new TreeDocument();
  const inRegion = (attributes: Readonly<Record<string, string>>): boolean => {
    const block = doc.element("p", "words");
    doc.element("div").add(doc.element("div", "", attributes).add(block));
    return isInsideMirror(block);
  };
  for (const region of [{ "aria-live": "polite" }, { "aria-live": "assertive" }, { role: "status" }, { role: "alert" }, { role: "log" }]) {
    assert.equal(inRegion(region), true, JSON.stringify(region));
  }
  assert.equal(inRegion({}), false);
  assert.equal(inRegion({ role: "main" }), false);
  assert.equal(inRegion({ "aria-hidden": "true", hidden: "" }), false);
  assert.equal(isInsideMirror(null), false);
});

test("a one pixel box is a screen reader's copy, and no box at all is a hidden slide", () => {
  const boxed = (rects: number, width: number, height: number): boolean =>
    isVisuallyHidden({
      getClientRects: () => Array.from({ length: rects }),
      getBoundingClientRect: () => ({ width, height })
    });
  assert.equal(boxed(1, 1, 1), true);
  assert.equal(boxed(0, 0, 0), false);
  assert.equal(boxed(1, 600, 48), false);
});

test("a path is tags and places among like siblings, from below the body", () => {
  const doc = new TreeDocument();
  const second = doc.element("p", "b");
  const main = doc.element("main").add(doc.element("p", "a"), doc.element("div"), second);
  doc.body.add(doc.element("div"), main);
  const read = createPathReader();
  assert.equal(read(second), "MAIN[0]/P[1]");
  assert.equal(read(null), "");
  assert.deepEqual(doc.body.under().map(read), ["DIV[0]", "MAIN[0]", "MAIN[0]/P[0]", "MAIN[0]/DIV[0]", "MAIN[0]/P[1]"]);
});
