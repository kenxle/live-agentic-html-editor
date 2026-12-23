/*
 * read-when: A mark for what the agent changed is on a block someone is working in, or slow.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { markWhatChanged } from "../../../../../../src/browser/review-layer/review/reload/changed-marks.ts";
import { SNAPSHOT_MAX_BLOCKS } from "../../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import type { BlockSnapshot } from "../../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import { createHighlights } from "../../../../../../src/browser/review-layer/protection/highlight.ts";
import { TreeDocument, TreeElement } from "../fake-tree.ts";

let siblingReads = 0;

class Block extends TreeElement {
  isConnected = true;

  override get nextElementSibling(): TreeElement | null {
    siblingReads += 1;
    return super.nextElementSibling;
  }

  override get previousElementSibling(): TreeElement | null {
    siblingReads += 1;
    return super.previousElementSibling;
  }
}

class Page extends TreeDocument {
  override element(tag: string, words = "", attributes: Readonly<Record<string, string>> = {}): Block {
    return new Block(this.reads, tag, words, attributes);
  }

  createRange(): { readonly selectNodeContents: () => void } {
    return { selectNodeContents: () => undefined };
  }
}

function isDocument(page: object): page is Document {
  return "createRange" in page;
}

function isRange(value: object): value is Range {
  return "commonAncestorContainer" in value;
}

function isHandle(value: object): value is { readonly id: string; readonly node: null } & ReturnType<Comments["openBoxes"]>[number] {
  return "id" in value;
}

type Comments = Parameters<typeof markWhatChanged>[1]["comments"];

function was(texts: readonly string[], excluded: Partial<BlockSnapshot> = {}): BlockSnapshot {
  return { texts, excludedPaths: new Set(), excludedTexts: new Set(), ...excluded };
}

function mark(
  page: Page,
  before: BlockSnapshot | null,
  busy: { readonly editing?: TreeElement; readonly boxOn?: TreeElement } = {}
) {
  if (!isDocument(page)) throw new Error("not a page");
  const marks: string[] = [];
  const box = { id: "itm_box" };
  const range = { commonAncestorContainer: busy.boxOn };
  const comments: Comments = {
    highlights: {
      ...createHighlights({ document: null }),
      markChanged: (key) => {
        marks.push(key);
        return true;
      },
      rangeFor: () => (isRange(range) ? range : null)
    },
    openBoxes: () => (busy.boxOn && isHandle(box) ? [box] : [])
  };
  const result = markWhatChanged(before, { document: page, comments, isProtected: (el) => Object.is(el, busy.editing) });
  return { marks, result };
}

const paragraphs = (...words: readonly string[]): Page => {
  const page = new Page();
  page.paragraphs(...words);
  return page;
};

test("the blocks whose words are new are marked, and this page's words are handed back for the next reload", () => {
  const { marks, result } = mark(paragraphs("one", "two again", "three"), was(["one", "two", "three"]));
  assert.deepEqual(marks, ["1:two again"]);
  assert.deepEqual(result, { marked: 1, texts: ["one", "two again", "three"] });
});

test("without a page that left, nothing is marked and the words are still noted", () => {
  const { marks, result } = mark(paragraphs("one"), null);
  assert.deepEqual(marks, []);
  assert.deepEqual(result, { marked: 0, texts: ["one"] });
});

test("the page's own movers are not marked, by their place or by their words", () => {
  const before = was(["one", "two", "three"], { excludedPaths: new Set(["P[1]"]), excludedTexts: new Set(["cycling words"]) });
  assert.deepEqual(mark(paragraphs("one", "moved", "cycling words"), before).marks, []);
  assert.deepEqual(mark(paragraphs("one", "two", "4 / 12"), was(["one", "two", "3 / 12"])).marks, []);
});

test("a copy for screen readers is not marked", () => {
  const page = paragraphs("one", "two again");
  const [, second] = page.body.elements;
  assert.ok(second);
  second.box = { top: 0, width: 1, height: 1 };
  assert.deepEqual(mark(page, was(["one", "two"])).marks, []);
});

test("a block being edited, or with an open box on words in it, is left alone", () => {
  const page = paragraphs("one", "two again", "three again");
  const [, second, third] = page.body.elements;
  assert.ok(second && third);
  const before = was(["one", "two", "three"]);
  assert.deepEqual(mark(page, before, { editing: second }).marks, ["2:three again"]);
  const word = page.element("em");
  word.parentNode = third;
  assert.deepEqual(mark(page, before, { boxOn: word }).marks, ["1:two again"]);
});

test("a page over the limit is neither marked nor noted", () => {
  const words = [...Array(SNAPSHOT_MAX_BLOCKS + 1).keys()].map((at) => "paragraph " + String(at));
  assert.deepEqual(mark(paragraphs(...words), was(["one"])).result, { marked: 0, texts: null });
});

test("finding where 400 changed blocks are reads each sibling a few times, not once for each block", () => {
  const cost = (count: number): number => {
    const page = paragraphs(...[...Array(count).keys()].map((at) => "new words " + String(at)));
    siblingReads = 0;
    assert.equal(mark(page, was(["old"])).marks.length, count);
    return siblingReads;
  };
  assert.ok(cost(400) <= 4 * 400, String(cost(400)));
});
