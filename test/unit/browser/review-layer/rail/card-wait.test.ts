/*
 * read-when: A test of when a card is late fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";
import { cardWait, waitsOnAgent } from "../../../../../src/browser/review-layer/rail/card-wait.ts";
import type { WaitFacts } from "../../../../../src/browser/review-layer/rail/card-wait.ts";
import { STATUS } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";

const NOW = Date.parse("2026-09-16T20:00:00.000Z");
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const CALM = { overdue: false, waitedMs: null, text: "" };

function readyItem(waitedMs: number, state: Item["state"] = STATE.READY): Item {
  const item = newItem({
    kind: KIND.COMMENT,
    state,
    note: "the heading is still wrong",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/"
  });
  return { ...item, created_at: ago(waitedMs), updated_at: ago(waitedMs) };
}

function facts(state: string | null, over: Partial<WaitFacts> = {}): WaitFacts {
  return {
    status: STATUS.STORED,
    answer: readAgentAnswer({ state }),
    refused: false,
    held: false,
    now: NOW,
    ...over
  };
}

test("a card waiting past the limit is overdue and says how long; a fresh one is not", () => {
  assert.deepEqual(cardWait(readyItem(720000), facts("waiting")), { overdue: true, waitedMs: 720000, text: "waiting 12m" });
  assert.deepEqual(cardWait(readyItem(20000), facts("waiting")), { overdue: false, waitedMs: 20000, text: "" });
});

test("no agent listening turns a card amber after two minutes, not after thirty seconds", () => {
  assert.equal(cardWait(readyItem(45000), facts("no_agent")).overdue, false);
  assert.equal(cardWait(readyItem(121000), facts("no_agent")).overdue, true);
});

test("a working agent, an unknown state or no answer keeps every card calm", () => {
  for (const state of ["working", "hibernating", null]) {
    assert.equal(cardWait(readyItem(2400000), facts(state)).overdue, false, String(state));
  }
  assert.equal(cardWait(readyItem(2400000), facts("waiting", { answer: null })).overdue, false);
});

test("never late: not stored, a draft, held, refused, answered, or one the page check holds open", () => {
  const old = readyItem(2400000);
  const answered: Item = {
    ...old,
    reply: { status: REPLY_STATUS.HANDLED, agent: "claude", at: ago(0), reason: null, text: null, files: [] }
  };
  assert.deepEqual(cardWait(old, facts("waiting", { status: STATUS.KEPT_LOCALLY })), CALM);
  assert.deepEqual(cardWait(old, facts("waiting", { status: null })), CALM);
  assert.deepEqual(cardWait(old, facts("waiting", { held: true })), CALM);
  assert.deepEqual(cardWait(old, facts("waiting", { refused: true })), CALM);
  assert.deepEqual(cardWait(readyItem(2400000, STATE.DRAFT), facts("waiting")), CALM);
  assert.deepEqual(cardWait(answered, facts("waiting")), CALM);
  assert.deepEqual(cardWait({ ...answered, handled_not_on_page: true }, facts("waiting")), CALM);
  assert.equal(waitsOnAgent(old), true);
  assert.equal(waitsOnAgent(answered), false);
  assert.equal(waitsOnAgent({ ...answered, handled_not_on_page: true }), false);
});

test("a time that is not a date never makes a card late", () => {
  assert.deepEqual(cardWait({ ...readyItem(0), updated_at: "", created_at: "soon" }, facts("waiting")), CALM);
});

test("a sign under three minutes old counts as someone listening: ten minutes, not two", () => {
  const heard = (ms: number): Partial<WaitFacts> => ({ answer: readAgentAnswer({ state: "no_agent", listening: false, monitor_at: ago(ms) }) });
  assert.equal(cardWait(readyItem(300000), facts("no_agent", heard(50000))).overdue, false);
  assert.equal(cardWait(readyItem(300000), facts("no_agent", heard(180000))).overdue, true);
  assert.equal(cardWait(readyItem(660000), facts("no_agent", heard(50000))).text, "waiting 11m");
});
