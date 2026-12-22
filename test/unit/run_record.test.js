// read-when: Changing the run record fixtures in src/shared/record_fixtures.js or the failure codes a run raises, or when its tests fail.

// The run fixtures hold together, and the run's failure codes exist. The run
// record's own rules are tested in test/unit/domain/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = require("../../src/shared/record.js");
const failures = require("../../src/shared/failures.js");
const { createFixtures } = require("../../src/shared/record_fixtures.js");

const CANARY = "zqxcanary";
const fx = () => createFixtures({ seed: "run" });

test("the four refusal codes and the three card codes are failure codes", () => {
  for (const code of ["RUN_BLOCK_REFUSED", "RUN_OVER_CEILING", "RUN_PLACEMENT_REFUSED", "RUN_TAKEBACK_CARRIES_RUN",
    "REPLAY_RUN_WRONG_TAG", "REPLAY_RUN_PLACED_ELSEWHERE", "RUN_EVENT_REFUSED", "SUGGESTION_NOT_FOUND"]) {
    assert.ok(failures.describe(code), code);
  }
  assert.equal(failures.describe("REPLAY_RUN_WRONG_TAG").message,
    "The agent placed '{first words}' as a {type}. You wrote a {type}, so Lahe sent it back.");
  assert.equal(failures.describe("REPLAY_RUN_PLACED_ELSEWHERE").message,
    "'{first words}' is already further down the page, so Lahe did not add it again.");
  assert.equal(failures.describe("RUN_EVENT_REFUSED").message,
    "The helper refused this edit, so the agent has not seen it. Your words are still on this page.");
});

test("every run fixture passes validation", () => {
  for (const f of fx().runFixtures()) {
    assert.equal(record.validateRun(f.item), null, f.name);
    record.validateItem(f.item);
  }
});

test("after equals the literal string written in each fixture", () => {
  for (const f of fx().runFixtures()) assert.equal(f.item.after, f.after, f.name);
});

test("change equals the exact sentence in each fixture and never quotes the run", () => {
  for (const f of fx().runFixtures()) {
    assert.equal(f.item.change, f.change, f.name);
    assert.equal(f.item.change.indexOf(CANARY), -1, f.name + " quotes no run words");
  }
});

test("every run fixture's words hold the canary", () => {
  for (const f of fx().runFixtures()) {
    const words = JSON.stringify([f.item.after, f.item.new_blocks || null, f.item.remove_blocks || null]);
    assert.ok(words.indexOf(CANARY) !== -1, f.name);
  }
});

test("a split with no typing has no Added sentence", () => {
  const split = fx().runFixtures().find((f) => f.name === "split tail, no typing");
  assert.ok(split);
  assert.equal(split.item.change.indexOf("Added"), -1);
});

test("the worked example's after_html is the anchor then each block as its own element", () => {
  const worked = fx().runFixtures().find((f) => f.name === "worked example");
  assert.equal(
    worked.item.after_html,
    "What changed<h2>What the chat window cost me zqxcanary</h2><p>I lost my place <strong>every</strong> time zqxcanary</p>" +
      "<ul><li>scrolling</li><li>re-asking zqxcanary</li></ul>"
  );
});

test("the take-back fixture carries remove_blocks and never new_blocks", () => {
  const back = fx().runFixtures().find((x) => x.name === "take-back");
  assert.ok(Array.isArray(back.item.remove_blocks) && back.item.remove_blocks.length);
  assert.equal(back.item.new_blocks, undefined);
});

test("history entries carry the run fields", () => {
  const withHistory = fx().runFixtures().find((x) => x.name === "with an earlier run in history").item;
  const first = withHistory.after_history[0];
  assert.ok(Array.isArray(first.new_blocks) && first.new_blocks.length === 1);
  assert.equal(first.placement, "after_anchor");
});

test("the proofread question fixture carries suggestions on a question reply", () => {
  const q = fx().proofreadQuestion();
  assert.equal(q.reply.status, "question");
  assert.equal(q.reply.proofread, true);
  assert.ok(q.reply.suggestions.length > 0);
});

test("the old-shape fixture has nested blocks in after_html and no new_blocks", () => {
  const old = fx().oldShapeNested();
  assert.equal(old.new_blocks, undefined);
  assert.equal(record.isRunRecord(old), false);
  assert.ok(old.after_html.indexOf("<p>") !== -1);
});

