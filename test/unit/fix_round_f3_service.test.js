// read-when: Changing how a reply line's suggestions are bounded, or when its tests fail.

// Fix round F3, service side (free writing, reviews_impl/FIX_ROUND.md): the
// reply line's suggestions are bounded.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = require("../../src/contract/replies.ts");
const record = require("../../src/contract/run-limits.ts");
// --- SR 4: suggestions are bounded on the wire ------------------------------

function line(suggestions) {
  return JSON.stringify({ item: "c_1", rev: 1, status: "question", agent: "a", text: "Fixes?", proofread: true, suggestions: suggestions });
}

test("a reply line whose from or to is over the run's byte ceiling is refused", () => {
  const big = "x".repeat(record.NEW_BLOCKS_MAX_BYTES + 1);
  assert.equal(protocol.parseReplyLine(line([{ block: 0, from: big, to: "y" }])).ok, false);
  assert.equal(protocol.parseReplyLine(line([{ block: 0, from: "y", to: big }])).ok, false);
});

test("the suggestion bounds restate the run ceilings", () => {
  assert.equal(protocol.SUGGESTIONS_MAX, record.NEW_BLOCKS_MAX);
  assert.equal(protocol.SUGGESTION_TEXT_MAX, record.NEW_BLOCKS_MAX_BYTES);
});
