/*
 * read-when: A test of what a problem chip shows fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { chipLines } from "../../../../../src/browser/review-layer/rail/chip-rows.ts";
import { createChipRows } from "../../../../../src/browser/review-layer/rail/chip-rows.ts";
import type { ChipRows } from "../../../../../src/browser/review-layer/rail/chip-rows.ts";
import { failure } from "../../../../../src/contract/failures.ts";
import type { FailureName } from "../../../../../src/contract/failure-codes.ts";

export function domTypesFit(doc: Document): ChipRows {
  return createChipRows(doc, null, { act: () => null, dismiss: () => undefined });
}

function lines(name: FailureName, detail: string | null): ReturnType<typeof chipLines> {
  return chipLines({ ...failure(name, detail), count: 1 });
}

for (const name of ["COPY_FAILED", "EXPORT_FAILED", "STORAGE_QUOTA", "REPLY_LINE_MALFORMED", "HELPER_CONTRACT_OLDER"] as const) {
  test("the raw line of " + name + " waits behind Details", () => {
    const said = lines(name, "replies.jsonl line 4: Unexpected token");
    assert.deepEqual(said.folded, ["replies.jsonl line 4: Unexpected token"]);
    assert.equal(said.shown.includes("replies.jsonl line 4: Unexpected token"), false);
  });
}

test("the list of broken choices stays in sight, because its remedy introduces it", () => {
  const said = lines("CHOICE_GROUP_INERT", "plan: no name");
  assert.equal(said.shown.at(-1), "plan: no name");
  assert.deepEqual(said.folded, []);
});

test("a folded code keeps its remedy behind Details as well", () => {
  const said = lines("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin.");
  assert.deepEqual(said.shown, [failure("SYNC_ORIGIN_NOT_ALLOWED").message]);
  assert.equal(said.folded.at(-1), "Register the origin.");
  assert.equal(said.folded.length, 2);
});
