/*
 * read-when: Changing how full an edit is said to be, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { committedEdit } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import type { Sitting } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { sittingIn } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { CEILING_WARN_RATIO, RUN_BLOCK_OVERHEAD, RUN_BYTES_FACTOR, createSizeLimit } from "../../../../../src/browser/review-layer/editing/size-limit.ts";
import type { EditSize } from "../../../../../src/browser/review-layer/editing/size-limit.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item, RunBlock } from "../../../../../src/contract/record.ts";
import { NEW_BLOCKS_MAX, NEW_BLOCKS_MAX_BYTES, RUN_RECORD_MAX_BYTES } from "../../../../../src/contract/run-limits.ts";
import { blocksBytes, recordBytes } from "../../../../../src/domain/run-record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "size" });

function paragraphs(count: number, words: number): RunBlock[] {
  return [...Array(count).keys()].map((index) => ({ tag: "p", html: ('Block ' + String(index) + ' says "x" &amp; more. ').repeat(words) }));
}

function sittingWith(blocks: readonly RunBlock[]): Sitting {
  return { ...sittingIn(fixtures.runItem({ new_blocks: [] })), blocks };
}

function committedBytes(item: Item, sitting: Sitting, wasCommitted: boolean): number {
  const committed = committedEdit(item, sitting, "run", wasCommitted);
  assert.ok(committed);
  return recordBytes(committed);
}

function sizeOf(blocks: readonly RunBlock[]): EditSize {
  return { blocks: blocks.length, bytes: blocksBytes(blocks), anchorBytes: 0 };
}

test("the size is what the commit writes, also after twelve revisions", () => {
  let item = fixtures.runItem({ new_blocks: [], state: STATE.DRAFT });
  for (let rev = 2; rev <= 12; rev += 1) item = committedEdit(item, sittingWith(paragraphs(60, 1 + rev)), "run", true) ?? item;
  const blocks = paragraphs(60, 15);
  const limit = createSizeLimit(() => committedBytes(item, sittingWith(blocks), true));
  limit.note(sizeOf(blocks));
  assert.ok(limit.ratio() >= committedBytes(item, sittingWith(blocks), true) / RUN_RECORD_MAX_BYTES);
});

test("between measurements the factor covers each byte typed and each block added", () => {
  const item = fixtures.runItem({ new_blocks: [], state: STATE.DRAFT });
  const blocks = paragraphs(40, 8);
  const extra = ' "x" &amp; y'.repeat(50);
  const [first, ...rest] = blocks;
  assert.ok(first);
  const more = [{ ...first, html: first.html + extra }, ...rest, { tag: "p", html: "z" }];
  const measured = committedBytes(item, sittingWith(blocks), false);
  const grown = sizeOf(more).bytes - sizeOf(blocks).bytes;
  assert.ok(measured + grown * RUN_BYTES_FACTOR + RUN_BLOCK_OVERHEAD >= committedBytes(item, sittingWith(more), false));
});

test("the bar warns from nine tenths", () => {
  assert.equal(CEILING_WARN_RATIO, 0.9);
});

test("an edit is as full as the fullest of its three limits", () => {
  const limit = createSizeLimit(() => 0);
  limit.note({ blocks: NEW_BLOCKS_MAX / 2, bytes: 10, anchorBytes: 0 });
  assert.equal(limit.ratio(), 0.5);
  limit.note({ blocks: 1, bytes: NEW_BLOCKS_MAX_BYTES * 0.75, anchorBytes: 0 });
  assert.equal(limit.ratio(), 0.75);
  const heavy = createSizeLimit(() => RUN_RECORD_MAX_BYTES * CEILING_WARN_RATIO);
  heavy.note({ blocks: 1, bytes: 1, anchorBytes: 0 });
  assert.equal(heavy.ratio(), CEILING_WARN_RATIO);
});

test("what would pass a limit is refused, and what just fits is not", () => {
  const limit = createSizeLimit(() => 0);
  limit.note({ blocks: NEW_BLOCKS_MAX - 1, bytes: 100, anchorBytes: 0 });
  assert.equal(limit.allows({ blocks: 1, bytes: 0 }), true);
  assert.equal(limit.allows({ blocks: 2, bytes: 0 }), false);
  assert.equal(limit.allows({ blocks: 0, bytes: NEW_BLOCKS_MAX_BYTES - 100 }), true);
  assert.equal(limit.allows({ blocks: 0, bytes: NEW_BLOCKS_MAX_BYTES }), false);
  const full = createSizeLimit(() => RUN_RECORD_MAX_BYTES);
  full.note({ blocks: 1, bytes: 1, anchorBytes: 0 });
  assert.equal(full.allows({ blocks: 0, bytes: 1 }), false);
});

test("the record is measured when the edit opens and again only near a limit", () => {
  let measured = 0;
  let size = 1000;
  const limit = createSizeLimit(() => {
    measured += 1;
    return size;
  });
  for (let blocks = 0; blocks < 300; blocks += 1) limit.note({ blocks, bytes: blocks * 100, anchorBytes: 0 });
  assert.equal(measured, 1);
  size = RUN_RECORD_MAX_BYTES * 0.95;
  const near = createSizeLimit(() => {
    measured += 1;
    return size;
  });
  measured = 0;
  for (let typed = 0; typed < 100; typed += 1) near.note({ blocks: 1, bytes: typed, anchorBytes: 0 });
  assert.equal(measured, 1, "a key near the limit does not measure the whole record");
});

test("an estimate over the limit is checked against the real size before anything is refused", () => {
  let size = RUN_RECORD_MAX_BYTES - 100;
  const limit = createSizeLimit(() => size);
  limit.note({ blocks: 1, bytes: 0, anchorBytes: 0 });
  limit.note({ blocks: 1, bytes: 20, anchorBytes: 0 });
  assert.equal(limit.allows({ blocks: 0, bytes: 1 }), true);
  size = RUN_RECORD_MAX_BYTES;
  limit.note({ blocks: 1, bytes: 80, anchorBytes: 0 });
  assert.equal(limit.allows({ blocks: 0, bytes: 1 }), false);
});

test("words typed into the first block count toward the record and not toward the new blocks", () => {
  let record = 1000;
  const limit = createSizeLimit(() => record);
  limit.note({ blocks: 0, bytes: 0, anchorBytes: 100 });
  record = RUN_RECORD_MAX_BYTES + 1;
  limit.note({ blocks: 0, bytes: 0, anchorBytes: RUN_RECORD_MAX_BYTES / 4 });
  assert.ok(limit.ratio() >= 1);
  assert.equal(limit.allows({ blocks: 0, bytes: 1 }), false);
  record = 1000;
  const roomy = createSizeLimit(() => record);
  roomy.note({ blocks: 0, bytes: 0, anchorBytes: NEW_BLOCKS_MAX_BYTES });
  assert.equal(roomy.allows({ blocks: 0, bytes: 1 }), true);
});
