/*
 * read-when: Changing src/browser/review-layer/anchoring/selection.ts, or when one of these tests fails.
 * not-for: The caret in a real page; see the editing, protection and undo browser specs.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  BLOCK_TAGS,
  blockFor,
  caretContainer,
  caretNode,
  containsCaret,
  currentRange,
  hasSelection,
  placeCaretAtStart,
  selectedRange
} from "../../../../../src/browser/review-layer/anchoring/selection.ts";

interface FakeNode {
  readonly nodeType: number;
  readonly tagName?: string;
  parentElement: FakeNode | null;
  contains?: (other: FakeNode) => boolean;
}

function node(nodeType: number, tagName: string | null, parent: FakeNode | null = null): FakeNode {
  const made: FakeNode = {
    nodeType,
    ...(tagName === null ? {} : { tagName }),
    parentElement: parent,
    contains(other) {
      for (let at: FakeNode | null = other; at !== null; at = at.parentElement) if (at === made) return true;
      return false;
    }
  };
  return made;
}

interface FakeRange {
  startContainer: FakeNode | null;
  collapsedToStart: boolean;
  cloneRange(): FakeRange;
  selectNodeContents(target: FakeNode): void;
  collapse(toStart: boolean): void;
}

function range(startContainer: FakeNode | null): FakeRange {
  const made: FakeRange = {
    startContainer,
    collapsedToStart: false,
    cloneRange: () => range(made.startContainer),
    selectNodeContents(target) {
      made.startContainer = target;
    },
    collapse(toStart) {
      made.collapsedToStart = toStart;
    }
  };
  return made;
}

interface FakeSelection {
  ranges: FakeRange[];
  isCollapsed: boolean;
}

function install(t: TestContext, held: FakeSelection | null): void {
  const selection =
    held === null
      ? null
      : {
          get rangeCount() {
            return held.ranges.length;
          },
          get isCollapsed() {
            return held.isCollapsed;
          },
          getRangeAt: (index: number) => held.ranges[index],
          removeAllRanges() {
            held.ranges = [];
          },
          addRange(added: FakeRange) {
            held.ranges.push(added);
          }
        };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { getSelection: () => selection } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createRange: () => range(null) } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
}

function read(fn: () => unknown): unknown {
  return fn();
}

function withElement(fn: unknown, el: FakeNode | null): unknown {
  if (typeof fn !== "function") throw new Error("not a function");
  const got: unknown = Reflect.apply(fn, undefined, [el]);
  return got;
}

test("the block tags are uppercase, for comparing tagName", () => {
  assert.deepEqual(BLOCK_TAGS, [
    "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TD", "TH", "DD", "DT", "FIGCAPTION", "PRE", "DIV",
    "SECTION", "ARTICLE"
  ]);
});

function assertEmpty(): void {
  const el = node(1, "P");
  assert.equal(currentRange(), null);
  assert.equal(caretNode(), null);
  assert.equal(caretContainer(), null);
  assert.equal(selectedRange(), null);
  assert.equal(hasSelection(), false);
  assert.equal(withElement(containsCaret, el), false);
  assert.equal(blockFor(null), null);
}

test("with no page every read gives its empty answer", () => {
  assertEmpty();
  assert.equal(withElement(placeCaretAtStart, node(1, "P")), false);
});

test("a selection with no range, or no selection at all, reads as empty", (t) => {
  install(t, { ranges: [], isCollapsed: false });
  assertEmpty();
});

test("a document that gives no selection object reads as empty", (t) => {
  install(t, null);
  assertEmpty();
  assert.equal(withElement(placeCaretAtStart, node(1, "P")), false);
});

test("the current range is the selection's own, and the selected range is a clone", (t) => {
  const first = range(node(3, null, node(1, "P")));
  install(t, { ranges: [first], isCollapsed: true });
  assert.equal(read(currentRange), first);
  const clone = read(selectedRange);
  assert.notEqual(clone, first);
  assert.equal(read(caretNode), first.startContainer);
});

test("the caret container is the node when it is an element, else its parent", (t) => {
  const paragraph = node(1, "P");
  const held = { ranges: [range(node(3, null, paragraph))], isCollapsed: true };
  install(t, held);
  assert.equal(read(caretContainer), paragraph);
  held.ranges = [range(paragraph)];
  assert.equal(read(caretContainer), paragraph);
  held.ranges = [range(node(3, null))];
  assert.equal(read(caretContainer), null);
});

test("containsCaret is true for the caret node and its ancestors only", (t) => {
  const paragraph = node(1, "P");
  const text = node(3, null, paragraph);
  install(t, { ranges: [range(text)], isCollapsed: true });
  assert.equal(withElement(containsCaret, paragraph), true);
  assert.equal(withElement(containsCaret, node(1, "P")), false);
  assert.equal(withElement(containsCaret, null), false);
  assert.equal(withElement(containsCaret, text), true);
});

test("hasSelection is true only for a selection that is not collapsed", (t) => {
  const held = { ranges: [range(node(1, "P"))], isCollapsed: true };
  install(t, held);
  assert.equal(hasSelection(), false);
  held.isCollapsed = false;
  assert.equal(hasSelection(), true);
});

test("blockFor walks up to the first block tag, compared exactly", (t) => {
  const section = node(1, "SECTION");
  const item = node(1, "LI", section);
  const lower = node(1, "p", item);
  const span = node(1, "SPAN", lower);
  install(t, { ranges: [range(node(3, null, span))], isCollapsed: true });
  assert.equal(withElement(blockFor, span), item);
  assert.equal(withElement(blockFor, null), item);
  assert.equal(withElement(blockFor, section), section);
  assert.equal(withElement(blockFor, node(1, "SPAN", node(9, "DIV"))), null);
});

test("placeCaretAtStart leaves one collapsed range at the start of the element", (t) => {
  const held = { ranges: [range(node(1, "DIV")), range(node(1, "DIV"))], isCollapsed: false };
  install(t, held);
  const target = node(1, "P");
  assert.equal(withElement(placeCaretAtStart, null), false);
  assert.equal(held.ranges.length, 2);
  assert.equal(withElement(placeCaretAtStart, target), true);
  assert.equal(held.ranges.length, 1);
  assert.equal(held.ranges[0]?.startContainer, target);
  assert.equal(held.ranges[0].collapsedToStart, true);
});
