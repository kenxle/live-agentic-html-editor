/*
 * read-when: Changing what one-element readers answer for callers outside the anchor engine, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findByStamp,
  fingerprintOf,
  foundContextFor,
  headingOf,
  pathOf,
  signatureOf,
  wordsOf
} from "../../../../../src/browser/review-layer/anchoring/element-readers.ts";
import { withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import { FakeDocument } from "../support/fake-page.ts";

test("the path counts same-tag children, skipped ones included, and the scope's own path is its tag", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "x");
  const div = doc.element("div", {}, doc.element("p", { "data-lahe": "chrome" }, "chip"), p);
  doc.body.append(doc.element("div"), div);
  assert.equal(pathOf(p, doc.body), "body>div:2>p:2");
  assert.equal(pathOf(doc.body, doc.body), "body>");
});

test("the fingerprint keeps the author's ids and classes up to four parents, the scope included", () => {
  const doc = new FakeDocument();
  const target = doc.element("p", { class: "body lahe-mark body", id: " " }, "words");
  const card = doc.element("section", { id: "second", class: "card" }, doc.element("p"), target);
  doc.body.append(card);
  assert.deepEqual(fingerprintOf(target, doc.body), {
    tag: "p",
    element_id: " ",
    classes: ["body"],
    chain: [
      { tag: "section", id: "second", classes: ["card"] },
      { tag: "body", id: null, classes: [] }
    ],
    ordinal: 2
  });
});

test("the fingerprint stops after four parents, and an element with no parent has ordinal 0", () => {
  const doc = new FakeDocument();
  const deep = doc.element("p");
  doc.body.append(doc.element("a", {}, doc.element("b", {}, doc.element("c", {}, doc.element("d", {}, doc.element("e", {}, deep))))));
  const print = fingerprintOf(deep, doc.body);
  assert.deepEqual(print.chain.map((hop) => hop.tag), ["e", "d", "c", "b"]);
  assert.equal(fingerprintOf(doc.body, doc.body).ordinal, 0);
});

test("the context found around an element is cut to the length stored, and a side with nothing stored is empty", () => {
  const doc = new FakeDocument();
  const target = doc.element("p", {}, "target");
  doc.body.append(doc.element("p", {}, "one two"), target, doc.element("p", {}, "three four"));
  assert.deepEqual(foundContextFor(target, doc.body, { prefix: "two", suffix: "thr" }), { prefix: "two", suffix: "thr" });
  assert.deepEqual(foundContextFor(target, doc.body, { prefix: "a much longer stored prefix", suffix: "" }), { prefix: "one two", suffix: "" });
  assert.deepEqual(foundContextFor(target, doc.body, { prefix: null }), { prefix: "", suffix: "" });
  assert.deepEqual(foundContextFor(target, doc.body, {}), { prefix: "", suffix: "" });
});

test("the context is read at the ring stored, and a ring past the last reads the last", () => {
  const doc = new FakeDocument();
  const target = doc.element("em", {}, "x");
  const line = doc.element("p", {}, target);
  const card = doc.element("div", {}, doc.element("h3", {}, "a.md"), line);
  doc.body.append(card, doc.element("div", {}, "other card"));
  const at = (level: number): { prefix: string; suffix: string } =>
    foundContextFor(target, doc.body, { prefix: "zzzz", suffix: "zzzzzzzzzzzz", context_level: level });
  assert.deepEqual(at(0), { prefix: "a.md", suffix: "" });
  assert.deepEqual(at(1), { prefix: "", suffix: "other card" });
  assert.deepEqual(at(9), at(1));
  assert.deepEqual(at(0.5), at(0));
  assert.deepEqual(foundContextFor(target, doc.body, { prefix: "zzzz", suffix: "", context_level: -3 }), { prefix: "a.md", suffix: "" });
});

test("words, signature, heading and the stamped elements", () => {
  const doc = new FakeDocument();
  const image = doc.element("img", { src: "a.png", "data-lahe-id": "e1" });
  doc.body.append(doc.element("h2", {}, "Head"), doc.element("p", {}, " some  words "), image);
  const paragraph = doc.body.elements[1];
  assert.ok(paragraph);
  assert.equal(wordsOf(paragraph), "some words");
  assert.equal(signatureOf(image), "img|src=a.png|alt=|srcset=");
  assert.equal(headingOf(image, doc.body), "Head");
  assert.deepEqual(findByStamp(doc.body, "e1"), [image]);
  assert.deepEqual(findByStamp(doc.body, "none"), []);
});

test("in a session with no watcher, one element readers share the reading", () => {
  const doc = new FakeDocument();
  const rows = [...Array(20).keys()].map((i) => doc.element("p", {}, "row " + String(i)));
  doc.body.append(...rows);
  withPageReading(doc.body, () => {
    const first = doc.pageCalls(() => {
      for (const row of rows) headingOf(row, doc.body);
    });
    assert.ok(first > 0);
    assert.equal(
      doc.pageCalls(() => {
        for (const row of rows) {
          headingOf(row, doc.body);
          wordsOf(row);
        }
      }) < 25,
      true
    );
  });
});
