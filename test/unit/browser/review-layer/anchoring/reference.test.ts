/*
 * read-when: Changing how a stored reference of any age is read, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readReference } from "../../../../../src/browser/review-layer/anchoring/reference.ts";

test("a choice reference is a choice, with its name checked against the grammar", () => {
  assert.deepEqual(readReference({ kind: "choice", group: "lesson-one" }), { kind: "choice", name: "lesson-one", group: "lesson-one" });
  assert.deepEqual(readReference({ kind: "choice", group: "Has Caps" }), { kind: "choice", name: "Has Caps", group: null });
  assert.deepEqual(readReference({ kind: "choice", group: 4 }), { kind: "choice", name: "", group: null });
});

test("only probe_kind element makes a signature, and a reference from before that field is words", () => {
  const words = readReference({ probe: " some  words " });
  assert.ok(words.kind === "region");
  assert.deepEqual(words.probe, { kind: "words", words: "some words" });
  const signature = readReference({ probe: "img|src=a.png|alt=|srcset=", probe_kind: "element" });
  assert.ok(signature.kind === "region");
  assert.deepEqual(signature.probe, {
    kind: "signature",
    signature: "img|src=a.png|alt=|srcset=",
    spelling: "embedded"
  });
});

test("any age and any damage reads as a region with the missing parts missing", () => {
  const empty = { kind: "region", probe: { kind: "none" }, stamp: null, tag: null, attr: null, prefix: null, suffix: null, level: 0, twins: 1 };
  for (const stored of [undefined, null, 7, "text", [], {}, { probe: 7, stamp: {}, attr: 2, prefix: 1, suffix: false, fingerprint: { tag: 3 }, context_level: "2" }]) {
    assert.deepEqual(readReference(stored), empty, JSON.stringify(stored));
  }
  assert.deepEqual(readReference({ probe: "   ", context_level: -1, attr: "", stamp: "" }), empty);
});

test("the fields that are read are kept, and the rest ignored", () => {
  assert.deepEqual(
    readReference({ stamp: "e1", attr: "pitch", prefix: "a", suffix: "", fingerprint: { tag: "p" }, context_level: 2, ok: false, where: "x" }),
    { kind: "region", probe: { kind: "none" }, stamp: "e1", tag: "p", attr: "pitch", prefix: "a", suffix: "", level: 2, twins: 1 }
  );
});
