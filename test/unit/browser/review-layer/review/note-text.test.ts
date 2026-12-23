/*
 * read-when: Changing how a card's note is read as plain text, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { plainTextOf } from "../../../../../src/browser/review-layer/review/note-text.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "nodeType" in value;
}

function read(node: FakeElement): string {
  const plain: unknown = node;
  assert.ok(isNode(plain));
  return plainTextOf(plain);
}

test("a br is a line break", () => {
  const doc = new FakeDocument();
  assert.equal(read(doc.element("div", {}, "one", doc.element("br"), "two")), "one\ntwo");
});

test("a line the browser wrapped in an element starts its own line, and the first continues", () => {
  const doc = new FakeDocument();
  const note = doc.element("div", {}, "one", doc.element("div", {}, "two"), doc.element("div", {}, "three"));
  assert.equal(read(note), "one\ntwo\nthree");
  assert.equal(read(doc.element("div", {}, doc.element("div", {}, "only"))), "only");
});

test("no node reads as nothing", () => {
  assert.equal(plainTextOf(null), "");
});
