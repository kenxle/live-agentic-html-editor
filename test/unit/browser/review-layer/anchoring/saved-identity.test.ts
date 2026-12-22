/*
 * read-when: A test of what a stored reference says about identity fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readIdentity } from "../../../../../src/browser/review-layer/anchoring/saved-identity.ts";

const NOTHING = {
  attr: "",
  elementId: null,
  tag: null,
  classes: [],
  chain: [],
  path: null,
  heading: null,
  context: { prefix: null, suffix: null, level: 0 },
  wordsBefore: "",
  wordsAfter: ""
};

test("a reference of any age reads, and a missing, null or wrongly typed field counts as not saved", () => {
  const damaged: readonly unknown[] = [
    undefined,
    null,
    "a reference",
    7,
    [],
    {},
    { fingerprint: null, attr: null, path: null, prefix: null, suffix: null, heading: null, context_level: null },
    { fingerprint: "span", attr: 4, path: 9, prefix: [], suffix: {}, heading: 3, context_level: "2" },
    { fingerprint: { tag: 1, element_id: 12, classes: null, chain: "div" }, context_level: -1 }
  ];
  for (const stored of damaged) assert.deepEqual(readIdentity(stored), NOTHING, JSON.stringify(stored));
});

test("the saved values are read, with the region name and the text around normalized", () => {
  const read = readIdentity({
    attr: "  the   upload door ",
    path: "body>p:1",
    heading: "Doors",
    prefix: " the  step before ",
    suffix: "after",
    context_level: 2,
    fingerprint: {
      tag: "span",
      element_id: "pill",
      classes: ["a", "a", 3, null, "b"],
      chain: [{ tag: "a", classes: ["card"] }, null, {}]
    }
  });
  assert.equal(read.attr, "the upload door");
  assert.equal(read.path, "body>p:1");
  assert.equal(read.heading, "Doors");
  assert.equal(read.elementId, "pill");
  assert.equal(read.tag, "span");
  assert.deepEqual(read.classes, ["a", "a", "b"], "a name twice stays twice, an entry that is not text goes");
  assert.deepEqual(read.context, { prefix: " the  step before ", suffix: "after", level: 2 });
  assert.equal(read.wordsBefore, "the step before");
  assert.deepEqual(
    read.chain,
    [
      { tag: "a", classes: ["card"] },
      { tag: null, classes: [] },
      { tag: null, classes: [] }
    ],
    "an entry that is not an object still counts as a level"
  );
});
