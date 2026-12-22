/*
 * read-when: Changing src/browser/review-layer/anchoring/regions.ts, a region's label or lost state, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { LABEL_MAX, labelFor, lostFromMint, pinLabel } from "../../../../../src/browser/review-layer/anchoring/regions.ts";
import type { LabelSlot, RegionDescriptor } from "../../../../../src/browser/review-layer/anchoring/regions.ts";

const BASE: RegionDescriptor = { authorName: null, id: null, ariaLabel: null, heading: null, ordinal: 1, tag: "p", text: "some text" };

function label(over: RegionDescriptor): readonly [string, string] {
  const got = labelFor({ ...BASE, ...over });
  return [got.label, got.source];
}

test("the author-supplied attribute wins the label", () => {
  assert.deepEqual(label({ authorName: "Pricing blurb", id: "x" }), ["Pricing blurb", "author_attribute"]);
});

test("the fallback chain runs id, aria-label, name, heading, tag, then text", () => {
  assert.deepEqual(label({ id: "intro", ariaLabel: "a" }), ["intro", "id"]);
  assert.deepEqual(label({ ariaLabel: "Main copy", name: "n" }), ["Main copy", "aria_label"]);
  assert.deepEqual(label({ name: "logo.png", tag: "img", heading: "H" }), ["img logo.png", "element_name"]);
  assert.deepEqual(label({ name: "logo.png", tag: null }), ["logo.png", "element_name"]);
  assert.deepEqual(label({ heading: "Introduction", ordinal: 2 }), ["Introduction, p 2", "heading_ordinal"]);
  assert.deepEqual(label({ heading: "Introduction", ordinal: null, tag: null }), ["Introduction, block 1", "heading_ordinal"]);
  assert.deepEqual(label({}), ["p 1", "tag_ordinal"]);
  assert.deepEqual(label({ tag: null, text: "  a   long sentence that goes on past the fortieth character of it" }), [
    "a long sentence that goes on past the fo",
    "text_snippet"
  ]);
  assert.deepEqual(label({ id: "   " }), ["p 1", "tag_ordinal"]);
});

test("a label is pinned at first touch and never recomputed", () => {
  const region: LabelSlot = { label: null };
  assert.equal(pinLabel(region, { ...BASE, heading: "Introduction" }), region);
  assert.deepEqual(region, { label: "Introduction, p 1", label_source: "heading_ordinal" });
  pinLabel(region, { ...BASE, heading: "Something Else", ordinal: 7 });
  assert.equal(region.label, "Introduction, p 1");
});

test("a label is bounded so the rail cannot be blown out by a long paragraph", () => {
  assert.equal(LABEL_MAX, 80);
  assert.equal(labelFor({ authorName: "x".repeat(500) }).label, "x".repeat(79) + "\u2026");
  assert.equal(labelFor({ authorName: "x".repeat(80) }).label, "x".repeat(80));
});

test("a descriptor that produces no label at all fails loud", () => {
  const nothing: RegionDescriptor = { authorName: null, tag: null, text: null };
  assert.throws(() => labelFor(nothing), {
    message: "labelFor: no label source produced a label for " + JSON.stringify(nothing)
  });
});

test("a mint that failed, or one whose words identify nothing, is stamped lost", () => {
  const lost = (ref: Parameters<typeof lostFromMint>[0]): readonly unknown[] | null => {
    const got = lostFromMint(ref);
    if (got === null) return null;
    assert.match(got.at, /^\d{4}-\d\d-\d\dT/);
    return [got.code, got.reason];
  };
  assert.deepEqual(lost(null), ["ANCHOR_NO_TEXT_MATCH", null]);
  assert.deepEqual(lost({ ok: false }), ["ANCHOR_NO_TEXT_MATCH", null]);
  assert.deepEqual(lost({ failure: { failureCode: "ANCHOR_AMBIGUOUS", reason: "two" } }), ["ANCHOR_AMBIGUOUS", "two"]);
  assert.deepEqual(lost({ ok: true, text_unique: false, not_unique_reason: "not_unique_in_containing_block" }), [
    "ANCHOR_AMBIGUOUS",
    "not_unique_in_containing_block"
  ]);
  assert.deepEqual(lost({ ok: true, text_unique: false }), ["ANCHOR_NO_TEXT_MATCH", null]);
  assert.equal(lost({ ok: true, text_unique: false, stamp: "s1" }), null);
  assert.equal(lost({ ok: true, text_unique: true }), null);
});
