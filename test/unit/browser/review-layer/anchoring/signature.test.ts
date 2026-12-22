/*
 * read-when: Changing what an element with no words is recognised by, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { signatureOfElement, spellingOf } from "../../../../../src/browser/review-layer/anchoring/signature.ts";
import { embeddedName } from "../../../../../src/domain/embedded-value.ts";
import { FakeDocument } from "../support/fake-page.ts";

const doc = new FakeDocument();

test("an image is its src, alt and srcset, and anything else its own name attributes", () => {
  const image = doc.element("img", { src: " a.png ", alt: "Square  badge" });
  assert.equal(signatureOfElement(image, "embedded"), "img|src=a.png|alt=Square badge|srcset=");
  const button = doc.element("button", { id: "go", href: "#x" });
  assert.equal(signatureOfElement(button, "embedded"), "button|aria-label=|id=go|href=#x|value=");
});

test("an element that says nothing has an empty signature", () => {
  assert.equal(signatureOfElement(doc.element("img"), "embedded"), "");
  assert.equal(signatureOfElement(doc.element("p", {}, "words"), "embedded"), "");
  assert.equal(signatureOfElement(doc.element("svg"), "embedded"), "");
});

test("an svg adds its title, description and all its text, foreignObject included and a script's code not", () => {
  const chart = doc.element("svg", {},
    doc.element("title", {}, "Revenue by quarter"),
    doc.element("desc", {}, "bars"),
    doc.element("text", {}, "Q1"),
    doc.element("script", {}, "go()"),
    doc.element("foreignObject", {}, "html")
  );
  assert.equal(
    signatureOfElement(chart, "embedded"),
    "svg|aria-label=|id=|href=|value=|title=Revenue by quarter|desc=bars|text=Revenue by quarterbarsQ1html"
  );
});

test("a drawn text alone names an svg, and script and foreignObject do not", () => {
  const drawn = doc.element("svg", {}, doc.element("text", {}, "Q1"), doc.element("script", {}, "x"));
  assert.equal(signatureOfElement(drawn, "embedded"), "svg|aria-label=|id=|href=|value=|title=|desc=|text=Q1");
  const excluded = doc.element("svg", {}, doc.element("script", {}, "x"));
  assert.equal(signatureOfElement(excluded, "embedded"), "");
});

test("an svg that says nothing is named by a digest of its drawing", () => {
  const drawing = doc.element("svg", { viewBox: "0 0 2 2", "data-lahe-id": "e1" },
    doc.element("path", { d: "M0 0", class: "x" }),
    "\n  "
  );
  const markup = '<svg viewBox="0 0 2 2"><path class="x" d="M0 0"></path></svg>';
  assert.equal(
    signatureOfElement(drawing, "embedded"),
    "svg|aria-label=|id=|href=|value=|title=|desc=|text=|drawing=" + embeddedName("data:image/svg+xml," + markup)
  );
});

test("an embedded value is named, and alt text that only contains =data: is left as it is", () => {
  const src = "data:image/png;base64," + "A".repeat(500);
  const image = doc.element("img", { src, alt: "a|x=data:y" });
  const signature = signatureOfElement(image, "embedded");
  assert.equal(signature, "img|src=" + embeddedName(src) + "|alt=a|x=data:y|srcset=");
  assert.equal(signatureOfElement(image, "raw"), "img|src=" + src + "|alt=a|x=data:y|srcset=");
  assert.equal(spellingOf(signature), "embedded");
});

test("a saved signature holding a whole data: URL is spelled the old way", () => {
  assert.equal(spellingOf("img|src=data:image/png;base64,AAA|alt="), "raw");
  assert.equal(spellingOf("img|src= DATA:image/png,AAA|alt="), "raw");
  assert.equal(spellingOf("img|src=a.png|alt="), "embedded");
});
