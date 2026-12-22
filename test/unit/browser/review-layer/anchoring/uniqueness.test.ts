/*
 * read-when: Changing src/browser/review-layer/anchoring/uniqueness.ts, when a write is safe, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { MATCH, REASON, REASON_FAILURE_CODE, selectUnique } from "../../../../../src/browser/review-layer/anchoring/uniqueness.ts";
import type { Candidate, ContextReference } from "../../../../../src/browser/review-layer/anchoring/uniqueness.ts";
import { callUntyped } from "../../../contract/support/untyped.ts";
import { CASES, REFERENCE, candidatesFromBlocks } from "../../../../support/data/uniqueness-corpus.ts";
import type { CorpusCase } from "../../../../support/data/uniqueness-corpus.ts";

function named(name: string): CorpusCase {
  const found = CASES.find((entry) => entry.name === name);
  assert.ok(found, name);
  return found;
}

function exact(key: string, prefix: string | null, suffix: string | null): Candidate<string> {
  return { key, match: MATCH.EXACT, prefix, suffix };
}

function reasonFor(candidates: readonly Candidate<string>[], reference: ContextReference): readonly unknown[] {
  const got = selectUnique(candidates, reference);
  return [got.key, got.reason];
}

test("the closed names", () => {
  assert.deepEqual(MATCH, { EXACT: "exact", CONTAINS: "contains", STRUCTURE: "structure" });
  assert.deepEqual(REASON, {
    UNIQUE: "unique",
    CONTEXT_ELIMINATED_RIVALS: "context_eliminated_rivals",
    NO_TEXT_MATCH: "no_text_match",
    AMBIGUOUS: "ambiguous",
    STRUCTURE_ONLY: "structure_only"
  });
  assert.deepEqual(REASON_FAILURE_CODE, {
    no_text_match: "ANCHOR_NO_TEXT_MATCH",
    ambiguous: "ANCHOR_AMBIGUOUS",
    structure_only: "ANCHOR_STRUCTURE_ONLY"
  });
});

test("the fixture corpus: every case lands where the predicate says", () => {
  assert.equal(CASES.length, 7);
  for (const entry of CASES) {
    const got = selectUnique(candidatesFromBlocks(entry.blocks, REFERENCE), REFERENCE);
    assert.deepEqual({ bound: got.bound, reason: got.reason }, entry.expect, entry.name);
  }
});

test("a non-binding verdict carries the failure code the card will show", () => {
  for (const [name, code] of [["region_deleted", "ANCHOR_NO_TEXT_MATCH"], ["same_paragraph_duplicated", "ANCHOR_AMBIGUOUS"]] as const) {
    const got = selectUnique(candidatesFromBlocks(named(name).blocks, REFERENCE), REFERENCE);
    assert.equal(got.failureCode, code);
  }
});

test("a candidate found only by structure can never place a write", () => {
  const got = selectUnique([{ key: "a", match: MATCH.STRUCTURE, prefix: null, suffix: null, structure: true, heading: true }], {});
  assert.deepEqual(got, {
    bound: false,
    key: null,
    reason: "structure_only",
    failureCode: "ANCHOR_STRUCTURE_ONLY",
    considered: 0,
    survivors: 0,
    corroboration: { structure: false, heading: false }
  });
  assert.deepEqual(reasonFor([], {}), [null, "no_text_match"]);
});

test("structure and heading corroborate and never change the verdict", () => {
  const rivals = [{ ...exact("a", "P", "S"), structure: true, heading: true }, exact("b", "P", "S")];
  assert.deepEqual(reasonFor(rivals, { prefix: "P", suffix: "S" }), [null, "ambiguous"]);
  const bound = selectUnique([rivals[0] ?? exact("a", null, null)], {});
  assert.deepEqual(bound.corroboration, { structure: true, heading: true });
});

test("a single contains candidate binds, and two are ambiguous", () => {
  const contains = (key: string): Candidate<string> => ({ ...exact(key, null, null), match: MATCH.CONTAINS });
  assert.deepEqual(reasonFor([contains("only")], {}), ["only", "unique"]);
  assert.deepEqual(reasonFor([contains("a"), contains("b")], {}), [null, "ambiguous"]);
});

test("a single candidate binds even when its context has changed entirely", () => {
  const got = selectUnique([exact("only", "something else", null)], { prefix: "the old neighbour", suffix: "the old suffix" });
  assert.deepEqual(got, {
    bound: true,
    key: "only",
    reason: "unique",
    failureCode: null,
    considered: 1,
    survivors: 1,
    corroboration: { structure: false, heading: false }
  });
});

test("zero survivors and two survivors are the same verdict: fail closed", () => {
  const rivals = [exact("a", "X", "Y"), exact("b", "X", "Y")];
  const none = selectUnique(rivals, { prefix: "totally different", suffix: "also different" });
  const both = selectUnique(rivals, { prefix: "X", suffix: "Y" });
  assert.deepEqual([none.reason, none.survivors, both.reason, both.survivors], ["ambiguous", 0, "ambiguous", 2]);
});

test("context matching is whitespace tolerant, and one side may be shorter", () => {
  const rivals = [exact("a", "  the previous\n  block  ", null), exact("b", "another", null)];
  assert.deepEqual(reasonFor(rivals, { prefix: "the previous block" }), ["a", "context_eliminated_rivals"]);
  assert.deepEqual(reasonFor(rivals, { prefix: "the previous" }), ["a", "context_eliminated_rivals"]);
});

test("an empty stored context never eliminates a rival, and a stored one does not match nothing", () => {
  const rivals = [exact("a", "anything", "S"), exact("b", "else", "T")];
  for (const prefix of ["", null, "   "]) {
    assert.deepEqual(reasonFor(rivals, { prefix, suffix: "T" }), ["b", "context_eliminated_rivals"]);
  }
  assert.deepEqual(reasonFor([exact("a", "", null), exact("b", "something", null)], { prefix: "something" }), [
    "b",
    "context_eliminated_rivals"
  ]);
});

test("a stored context that is not text eliminates no rival and never throws", () => {
  const rivals = [exact("a", "7", null), exact("b", "else", null)];
  const got = callUntyped(selectUnique, rivals, { prefix: 7, suffix: {} });
  assert.ok(typeof got === "object" && got !== null && "reason" in got && "survivors" in got);
  assert.deepEqual([got.reason, got.survivors], ["ambiguous", 2]);
});

test("the predicate exposes no tunable number", () => {
  assert.equal(/threshold|confidence|score|0\.\d/.test(selectUnique.toString()), false, "no scalar may creep back in");
});
