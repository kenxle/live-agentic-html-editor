/*
 * read-when: Changing src/contract/field-class.ts, which fields are the reviewer's instruction and which are page data, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLASS_DATA,
  CLASS_INSTRUCTION,
  FIELD_CLASS,
  INSTRUCTION_PATHS,
  INTENT_FIELDS
} from "../../../src/contract/field-class.ts";
import { FIELD } from "../../../src/contract/record.ts";

const INSTRUCTION = ["note", "change", "choice.group", "choice.answer"];

test("the two classes are instruction and data", () => {
  assert.equal(CLASS_INSTRUCTION, "instruction");
  assert.equal(CLASS_DATA, "data");
});

test("the intent channel is exactly note and change, and a choice's group and answer are instruction too", () => {
  assert.deepEqual(INTENT_FIELDS, ["note", "change"]);
  assert.deepEqual(INSTRUCTION_PATHS, INSTRUCTION);
});

test("FIELD_CLASS has one entry for every field, note and change are instruction and the other thirty-two are data", () => {
  assert.deepEqual(Object.keys(FIELD_CLASS).sort(), Object.values(FIELD).sort());
  for (const [field, kind] of Object.entries(FIELD_CLASS)) {
    assert.equal(kind, field === "note" || field === "change" ? CLASS_INSTRUCTION : CLASS_DATA, field);
  }
  assert.equal(Object.values(FIELD_CLASS).filter((kind) => kind === CLASS_DATA).length, 32);
});
