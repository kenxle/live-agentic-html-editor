/*
 * read-when: Changing which elements the anchor engine may look at, or where its search starts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SKIP_TAGS,
  authorNameOf,
  eachElement,
  isDrawing,
  isSkipped,
  scopeFor,
  scopeOf
} from "../../../../../src/browser/review-layer/anchoring/page-tree.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

function tags(scope: FakeElement): string[] {
  const found: string[] = [];
  eachElement(scope, (element) => found.push(element.localName));
  return found;
}

export function domTypesFit(element: Element, html: HTMLElement, svg: SVGElement, image: HTMLImageElement, doc: Document): void {
  const found: (Element | null)[] = [scopeOf(element), scopeOf(html), scopeOf(svg), scopeOf(image), scopeOf(doc)];
  eachElement(html, (child) => found.push(child));
  eachElement(svg, (child) => found.push(child));
  const scope = scopeOf(doc);
  if (scope) eachElement(scope, (child) => found.push(child));
  scopeFor(image, doc);
  scopeFor(element, html);
  authorNameOf(svg);
  isDrawing(image);
}

test("an element is its own scope, a document gives its body, nothing gives null", () => {
  const doc = new FakeDocument();
  const main = doc.element("main");
  doc.body.append(main);
  assert.equal(scopeOf(main), main);
  assert.equal(scopeOf(doc), doc.body);
  assert.equal(scopeOf(null), null);
  assert.equal(scopeOf(undefined), null);
  assert.equal(scopeOf({ body: null, firstElementChild: main }), main);
});

test("with no root, the scope is the element's own body", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "words");
  doc.body.append(p);
  assert.equal(scopeFor(p, null), doc.body);
  assert.equal(scopeFor(p, p), p);
});

test("with no root and no body, the scope is the top of the element's tree", () => {
  const doc = new FakeDocument();
  const p = doc.element("p");
  const top = doc.element("div", {}, doc.element("section", {}, p));
  const bodiless = { tagName: "P", localName: "p", textContent: "", nodeType: 1, parentElement: top, children: [], childNodes: [], attributes: [], ownerDocument: { body: null, firstElementChild: null }, getAttribute: () => null };
  assert.equal(scopeFor(bodiless, null), top);
});

test("the skipped tags are a plain object keyed by lowercase tag", () => {
  for (const tag of ["script", "style", "template", "noscript", "head", "link", "meta", "title", "iframe", "object", "embed", "svg", "canvas"]) {
    assert.equal(Object.hasOwn(SKIP_TAGS, tag), true, tag);
  }
  assert.equal(Object.keys(SKIP_TAGS).length, 13);
});

test("skipped elements are not reached, a drawing is reached and not entered, a tool node is neither", () => {
  const doc = new FakeDocument();
  doc.body.append(
    doc.element("script", {}, doc.element("p")),
    doc.element("div", {},
      doc.element("svg", {}, doc.element("title", {}, "t"), doc.element("g")),
      doc.element("canvas"),
      doc.element("p")
    ),
    doc.element("div", { "data-lahe": "chrome" }, doc.element("p")),
    doc.element("svg", { "data-lahe": "wrap" }),
    doc.element("iframe")
  );
  assert.deepEqual(tags(doc.body), ["div", "svg", "canvas", "p"]);
});

test("which elements are skipped and which are drawings", () => {
  const doc = new FakeDocument();
  assert.equal(isSkipped(doc.element("style")), true);
  assert.equal(isSkipped(doc.element("svg")), true);
  assert.equal(isSkipped(doc.element("p", { "data-lahe": "chrome" })), true);
  assert.equal(isSkipped(doc.element("p")), false);
  assert.equal(isDrawing(doc.element("svg")), true);
  assert.equal(isDrawing(doc.element("canvas")), true);
  assert.equal(isDrawing(doc.element("svg", { "data-lahe": "chrome" })), false);
  assert.equal(isDrawing(doc.element("p")), false);
});

test("the author's name is the data-review-region value", () => {
  const doc = new FakeDocument();
  assert.equal(authorNameOf(doc.element("p", { "data-review-region": "pitch" })), "pitch");
  assert.equal(authorNameOf(doc.element("p")), null);
});
