// read-when: Changing the pure parts of the first round of editing fixes for free writing, or when its tests fail.
// not-for: The browser half; see test/browser/f1_editing_fixes.spec.js.

// Free writing, fix round F1 (editing): the parts of the fixes that are pure
// functions, so they are held by a unit test. The browser half is
// test/browser/f1_editing_fixes.spec.js.
//
// docs/features/20260928.01_free_writing/reviews_impl/FIX_ROUND.md, group F1.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/contract/field-class.ts"), require("../../src/contract/run-limits.ts"), require("../../src/contract/choice.ts"), require("../../src/contract/item-check.ts"), require("../../src/domain/mint.ts"), require("../../src/domain/page-identity.ts"), require("../../src/domain/stamp-source.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/thread.ts"), require("../../src/domain/page-check.ts"), require("../../src/domain/reply-unread.ts"), require("../../src/domain/accepted-page-texts.ts"), require("../../src/domain/subject.ts"), require("../../src/domain/change-text.ts"), require("../../src/domain/revert.ts"), require("../../src/domain/run-record.ts"), require("../../src/domain/run-check.ts"), require("../../src/domain/proofread.ts"), require("../../src/domain/choice-state.ts"));
const lifecycle = require("../../src/domain/lifecycle.ts");
const fixtures = require("../support/data/record-fixtures.ts").createFixtures().runFixtures();

function runItem() {
  return JSON.parse(JSON.stringify(fixtures.find((f) => f.name === "worked example").item));
}

// ---- design call 5, adversary A1: undo after the agent acted ---------------

test("undo takes back a ready item the agent already replied to (a question, a proofread)", () => {
  const item = runItem();
  assert.equal(item.state, "ready");
  assert.equal(lifecycle.undoTakesBack(item), false, "no reply yet: nothing landed, undo may drop it");

  const asked = Object.assign({}, item, { reply: { status: "question", text: "Proofread these?", at: "2026-09-29T00:00:00.000Z" } });
  assert.equal(lifecycle.undoTakesBack(asked), true, "the agent placed the words and asked");

  // After "Use the fixes": ready again at rev + 1, the question in the thread.
  const fixed = Object.assign({}, item, {
    rev: 2,
    reply: null,
    thread: [{ rev: 1, reviewer: { note: null }, agent: { status: "question", text: "Proofread?" } }]
  });
  assert.equal(lifecycle.undoTakesBack(fixed), true, "rev 1 is already in the source");

  // The reviewer rewording it after the question: a draft, still placed.
  assert.equal(lifecycle.undoTakesBack(Object.assign({}, fixed, { state: "draft" })), true);
});

test("undo on a handled item takes back; a not_handled one drops, as before", () => {
  const item = runItem();
  assert.equal(lifecycle.undoTakesBack(Object.assign({}, item, { state: "handled" })), true);
  const refused = Object.assign({}, item, { state: "not_handled", reply: { status: "not_handled", reason: "no" } });
  assert.equal(lifecycle.undoTakesBack(refused), false, "an agent that said not_handled changed nothing");
  assert.equal(lifecycle.undoTakesBack(null), false);
});

// ---- code_lead 20: a shape spelled once --------------------------------------

test("the F1 layer files read placement names and block tags from src/contract, not their own copies", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const read = (f) => fs.readFileSync(path.join(__dirname, "../../src/browser/review-layer", f), "utf8");
  const engine = [
    "anchor", "mint-reference", "describe", "element-readers", "page-tree", "reading-session", "reference",
    "page-element", "page-reading", "page-headings", "element-markup", "signature", "identity", "candidates"
  ].map((name) => "anchoring/" + name + ".ts");
  const protection = [
    "protect", "page-guard", "morph-frameworks", "region-key", "caret-offset", "block-snapshot", "run-snapshot"
  ].map((name) => "protection/" + name + ".ts");
  for (const f of [...engine, ...protection]) {
    const code = read(f)
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*)/.test(line))
      .join("\n");
    assert.equal(/["']start_of_container["']|["']after_anchor["']/.test(code), false, f + " spells a placement");
  }
});
