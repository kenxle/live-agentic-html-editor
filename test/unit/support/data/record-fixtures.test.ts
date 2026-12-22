/*
 * read-when: Changing test/support/data/record-fixtures.ts, the realistic records tests build on, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { validateItem } from "../../../../src/contract/item-check.ts";
import { emptyRegion, isRunRecord } from "../../../../src/contract/record.ts";
import { validateRun } from "../../../../src/domain/run-check.ts";
import { DEFAULT_PAGE, FIXED_AT, createFixtures } from "../../../support/data/record-fixtures.ts";
import type { Fixtures, RunFixture } from "../../../support/data/record-fixtures.ts";

const CANARY = "zqxcanary";

function fx(): Fixtures {
  return createFixtures({ seed: "run" });
}

function fixture(name: string): RunFixture {
  const found = fx().runFixtures().find((entry) => entry.name === name);
  assert.ok(found, name);
  return found;
}

test("the page and the time every fixture is made with", () => {
  assert.equal(FIXED_AT, "2026-08-12T00:00:00.000Z");
  assert.deepEqual(DEFAULT_PAGE, { origin: "http://localhost:7817", path: "/fixture", title: "Fixture page", seq: 1, source_hint: null });
  assert.deepEqual(createFixtures({ page: { path: "/x" } }).page, { ...DEFAULT_PAGE, path: "/x" });
});

test("ids count every generator call, and one seed gives identical records", () => {
  const one = fx();
  assert.equal(one.edit().id, "itm_run_edit_1");
  assert.equal(one.comment().id, "itm_run_comment_2");
  assert.equal(createFixtures().note().id, "itm_fx_note_1");
  const words = (): unknown[] => fx().oneOfEach().map((item) => [item.id, item.rev, item.before, item.after, item.note]);
  assert.deepEqual(words(), words());
});

test("every single fixture is a valid ready record with a whole region, and overrides win", () => {
  const all = fx().oneOfEach();
  assert.deepEqual(all.map((item) => item.kind), ["edit", "edit", "format_only", "delete", "comment", "note", "comment", "edit"]);
  for (const item of all) {
    validateItem(item);
    assert.deepEqual(Object.keys(item.region).sort(), Object.keys(emptyRegion()).sort());
  }
  assert.deepEqual(all.map((item) => item.state), ["ready", "ready", "ready", "ready", "ready", "ready", "draft", "ready"]);
  assert.equal(all[6]?.note, "half a th");
  assert.equal(all[7]?.region.lost?.code, "ANCHOR_NOT_FOUND");
  assert.equal(fx().edit({ after: "mine" }).after, "mine");
});

test("the twice-reworded edit has an earlier after that is neither the before nor the after", () => {
  const item = fx().editRewordedTwice();
  assert.equal(item.rev, 3);
  assert.equal(item.after, "The trainer writes one plan a week.");
  assert.equal(item.after_history[1]?.after, "The trainer writes a plan each week.");
});

test("many edits and pages are on their own regions and paths", () => {
  assert.deepEqual(fx().manyEdits(3).map((item) => item.region.label), ["Paragraph 1", "Paragraph 2", "Paragraph 3"]);
  assert.deepEqual(fx().acrossPages().map((item) => [item.page_path, item.page_seq]), [["/", 1], ["/clients", 2], ["/plans", 3]]);
});

test("every run fixture passes validation", () => {
  const all = fx().runFixtures();
  assert.equal(all.length, 11);
  for (const entry of all) {
    assert.equal(validateRun(entry.item), null, entry.name);
    validateItem(entry.item);
  }
});

test("after equals the literal string written in each fixture", () => {
  for (const entry of fx().runFixtures()) assert.equal(entry.item.after, entry.after, entry.name);
});

test("change equals the exact sentence in each fixture and never quotes the run", () => {
  for (const entry of fx().runFixtures()) {
    assert.equal(entry.item.change, entry.change, entry.name);
    assert.ok(!entry.change.includes(CANARY), entry.name + " quotes no run words");
  }
});

test("every run fixture's words hold the canary", () => {
  for (const { name, item } of fx().runFixtures()) {
    assert.ok(JSON.stringify([item.after, item.new_blocks ?? null, item.remove_blocks ?? null]).includes(CANARY), name);
  }
});

test("a split with no typing has no Added sentence", () => {
  assert.ok(!fixture("split tail, no typing").change.includes("Added"));
});

test("the worked example's after_html is the anchor then each block as its own element", () => {
  assert.equal(
    fixture("worked example").item.after_html,
    "What changed<h2>What the chat window cost me zqxcanary</h2><p>I lost my place <strong>every</strong> time zqxcanary</p>" +
      "<ul><li>scrolling</li><li>re-asking zqxcanary</li></ul>"
  );
});

test("the take-back fixture carries remove_blocks and never new_blocks", () => {
  const back = fixture("take-back").item;
  assert.ok(back.remove_blocks !== undefined && back.remove_blocks.length > 0);
  assert.equal(back.new_blocks, undefined);
});

test("history entries carry the run fields", () => {
  const first = fixture("with an earlier run in history").item.after_history[0];
  assert.equal(first?.new_blocks?.length, 1);
  assert.equal(first.placement, "after_anchor");
});

test("a run with new_blocks null has no new_blocks key", () => {
  assert.equal(Object.hasOwn(fx().runItem({ new_blocks: null }), "new_blocks"), false);
});

test("each forged run is refused with its code", () => {
  const forged = fx().forgedRuns();
  assert.deepEqual(forged.map((entry) => entry.code), [
    "RUN_BLOCK_REFUSED", "RUN_OVER_CEILING", "RUN_PLACEMENT_REFUSED", "RUN_TAKEBACK_CARRIES_RUN"
  ]);
  for (const entry of forged) assert.equal(validateRun(entry.item)?.code, entry.code, entry.name);
  assert.match(JSON.stringify(forged[2]?.item["after_history"]), /"placement":"sideways"/);
});

test("the proofread question fixture carries suggestions on a question reply", () => {
  const reply = fx().proofreadQuestion().reply;
  assert.equal(reply?.status, "question");
  assert.equal(reply.proofread, true);
  assert.equal(reply.suggestions?.length, 2);
});

test("the old-shape fixture has nested blocks in after_html and no new_blocks", () => {
  const old = fx().oldShapeNested();
  assert.equal(old.new_blocks, undefined);
  assert.equal(isRunRecord(old), false);
  assert.ok(old.after_html?.includes("<p>"));
});
