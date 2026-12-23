/*
 * read-when: A test of the wash over a committed run fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { washIndexes } from "../../../../../../src/browser/review-layer/rail/tabs/edit-wash.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";

test("a committed run washes its new blocks and never its moved tail", () => {
  const fixtures = createFixtures({ seed: "block-changes-wash" });
  const indexesOf = (name: string): readonly number[] => {
    const run = fixtures.runFixtures().find((entry) => entry.name === name);
    assert.ok(run, name);
    return washIndexes(run.item.new_blocks);
  };

  assert.deepEqual(indexesOf("worked example"), [0, 1, 2]);
  assert.deepEqual(indexesOf("split tail, with typing"), [1]);
  assert.deepEqual(indexesOf("split tail, no typing"), []);
  assert.deepEqual(washIndexes(fixtures.edit().new_blocks), [], "an ordinary edit is not a run");
});
