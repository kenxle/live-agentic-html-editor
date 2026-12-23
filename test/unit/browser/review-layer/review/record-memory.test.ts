/*
 * read-when: Changing when replay's answer about a record is used again, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecordMemory, sameRecordsToken } from "../../../../../src/browser/review-layer/review/record-memory.ts";

function counted(): { ask: (basis: readonly unknown[] | null) => string; asked: () => number; end: () => void } {
  const memory = createRecordMemory<string>();
  let asked = 0;
  return {
    ask: (basis) =>
      memory.recall("itm_1", basis, () => {
        asked += 1;
        return "answer " + String(asked);
      }),
    asked: () => asked,
    end: () => { memory.endPass(); }
  };
}

test("an answer stands while everything it was worked out from is the same", () => {
  const { ask, asked } = counted();
  const page = {};
  assert.equal(ask(["words", page]), "answer 1");
  assert.equal(ask(["words", page]), "answer 1");
  assert.equal(ask(["other words", page]), "answer 2");
  assert.equal(ask(["other words", {}]), "answer 3");
  assert.equal(ask(["other words"]), "answer 4");
  assert.equal(asked(), 4);
});

test("with nothing to compare it is worked out each time, and nothing is kept", () => {
  const { ask, asked } = counted();
  ask(["words"]);
  ask(null);
  ask(null);
  ask(["words"]);
  assert.equal(asked(), 4);
});

test("an answer no pass used is let go", () => {
  const { ask, asked, end } = counted();
  ask(["words"]);
  end();
  ask(["words"]);
  end();
  assert.equal(asked(), 1);
  end();
  ask(["words"]);
  assert.equal(asked(), 2);
});

test("the records' token is the same one until a record reads differently, comes or goes", () => {
  const first = sameRecordsToken(["a", "b"]);
  assert.equal(sameRecordsToken(["a", "b"]), first);
  const changed = sameRecordsToken(["a", "c"]);
  assert.notEqual(changed, first);
  assert.notEqual(sameRecordsToken(["a"]), changed);
});
