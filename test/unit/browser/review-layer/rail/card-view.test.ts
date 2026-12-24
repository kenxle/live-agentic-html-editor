/*
 * read-when: A test of what a card shows fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { cardView, drawnState, sameTurns } from "../../../../../src/browser/review-layer/rail/card-view.ts";
import type { CardInputs, CardView, TurnView } from "../../../../../src/browser/review-layer/rail/card-view.ts";
import { failure } from "../../../../../src/contract/failures.ts";
import { KIND, PLACEMENT, STATE } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { ArchivedReply, FoldedReply, Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";

function item(over: Partial<Item> = {}): Item {
  const made = newItem({
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "shorten this heading",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/"
  });
  return { ...made, id: "itm_a", updated_at: "2026-10-12T11:00:00.000Z", ...over };
}

function view(over: Partial<CardInputs> = {}): CardView {
  return cardView({
    item: item(),
    state: null,
    held: false,
    refusal: null,
    badges: [],
    message: null,
    notice: null,
    folded: false,
    closeable: true,
    page: null,
    ...over
  });
}

function reply(over: Partial<FoldedReply> = {}): FoldedReply {
  return { status: REPLY_STATUS.HANDLED, agent: "claude", reason: null, text: "Done.", files: [], at: "2026-10-12T12:00:00.000Z", ...over };
}

const toolRound = (over: Partial<Item> = {}): Item => {
  const base = item(over);
  return {
    ...base,
    region: {
      ...base.region,
      check_reopen: { rev: base.rev, at: "2026-10-12T12:00:00.000Z", stamp: "s1", tool: "page_check_stamp" }
    }
  };
};

test("the state chip follows the table, first match wins", () => {
  const refusal = failure("RUN_EVENT_REFUSED");
  const question = reply({ status: REPLY_STATUS.QUESTION, text: "Which one?" });
  const closed = item({ state: STATE.HANDLED, closed_by: "reviewer" });
  const rows: readonly (readonly [string, Partial<CardInputs>, string, string])[] = [
    ["refused beats everything", { refusal, item: closed }, "Not sent", "refused"],
    ["closed by the reviewer", { item: closed }, "Done", "handled"],
    ["an open question", { item: item({ reply: question }) }, "Question", "ready"],
    ["a question while held", { item: item({ reply: question }), held: true }, "Held", "held"],
    ["draft", { item: item({ state: STATE.DRAFT, note: "x" }) }, "Draft", "draft"],
    ["a draft is never held", { item: item({ state: STATE.DRAFT, note: "x" }), held: true }, "Draft", "draft"],
    ["ready", {}, "Open", "ready"],
    ["held", { held: true }, "Held", "held"],
    ["handled", { item: item({ state: STATE.HANDLED }) }, "Done", "handled"],
    ["not handled", { item: item({ state: STATE.NOT_HANDLED }) }, "Open", "not_handled"],
    ["a tool round is done", { item: toolRound() }, "Done", "handled"],
    ["a tool round's question is not the reviewer's", { item: toolRound({ reply: question }), state: STATE.READY }, "Open", "ready"]
  ];
  for (const [name, inputs, words, state] of rows) {
    const { chip } = view(inputs);
    assert.deepEqual([chip.words, chip.state], [words, state], name);
  }
  assert.equal(view({ item: closed }).chip.closedByReviewer, true);
  assert.equal(view({ item: item({ state: STATE.HANDLED }) }).chip.closedByReviewer, false);
});

test("the card's own state is never refused, and a named state is the one drawn", () => {
  assert.equal(view({ refusal: failure("RUN_EVENT_REFUSED") }).state, "ready");
  assert.equal(drawnState(item(), STATE.HANDLED, false), "handled");
  assert.equal(drawnState(item(), STATE.READY, true), "held", "naming ready does not undo the drawing");
  assert.equal(drawnState(item(), null, true), "held");
  assert.equal(drawnState(toolRound(), null, true), "handled");
});

test("the chip closes the thread only when someone listens, nothing refused it and it is really open", () => {
  const closes = (over: Partial<CardInputs>): boolean => view(over).chip.closeable;
  assert.equal(closes({}), true);
  assert.equal(closes({ item: item({ state: STATE.NOT_HANDLED }) }), true);
  assert.equal(closes({ closeable: false }), false);
  assert.equal(closes({ refusal: failure("RUN_EVENT_REFUSED") }), false);
  assert.equal(closes({ held: true }), false);
  assert.equal(closes({ item: item({ state: STATE.DRAFT, note: "x" }) }), false);
  assert.equal(closes({ item: item({ state: STATE.HANDLED }) }), false);
  assert.equal(closes({ item: toolRound(), state: STATE.READY }), false);
});

test("the kind has a word, and the time is the last change, else the making", () => {
  const kinds = Object.values(KIND).map((kind) => view({ item: item({ kind }) }).kind);
  assert.deepEqual(kinds, ["Comment", "Edit", "Deletion", "Formatting", "Note", "Choice"]);
  assert.equal(view().at, "2026-10-12T11:00:00.000Z");
  assert.equal(view({ item: item({ updated_at: "", created_at: "2026-10-01T00:00:00.000Z" }) }).at, "2026-10-01T00:00:00.000Z");
});

test("a card made by the reviewer's hands says so, and a draft that changed nothing is quiet", () => {
  assert.deepEqual(
    Object.values(KIND).map((kind) => view({ item: item({ kind }) }).handEdit),
    [false, true, true, true, false, false]
  );
  const blank = item({ state: STATE.DRAFT, kind: KIND.EDIT, note: null, placement: PLACEMENT.START_OF_CONTAINER, after: "" });
  assert.equal(view({ item: blank }).quiet, true);
  assert.equal(view({ item: { ...blank, after: "Now with words" } }).quiet, false);
  assert.equal(view().quiet, false);
});

test("the refusal is the first badge, unless its code already has one", () => {
  const refusal = failure("RUN_EVENT_REFUSED");
  const lost = failure("ANCHOR_LOST");
  assert.deepEqual(view({ badges: [lost], refusal }).badges, [refusal.message, lost.message]);
  assert.deepEqual(view({ badges: [lost, refusal], refusal }).badges, [lost.message, refusal.message]);
});

test("the agent's reply is one turn: its words, else its reason, and a question is loud", () => {
  assert.deepEqual(view({ message: reply({ files: ["a.md", 3, "", null] }) }).reply, {
    who: "claude",
    at: "2026-10-12T12:00:00.000Z",
    text: "Done.",
    files: ["a.md"],
    loud: false
  });
  const asked = view({ message: { status: REPLY_STATUS.QUESTION, agent: null, text: null, reason: "Which one?" } }).reply;
  assert.deepEqual([asked?.who, asked?.text, asked?.loud, asked?.at], ["Question from agent", "Which one?", true, null]);
  assert.equal(view().reply, null);
});

test("earlier answers to the same revision stand above it, each with its reason when that differs", () => {
  const prior = (over: Partial<ArchivedReply>): ArchivedReply => ({ status: REPLY_STATUS.NOT_HANDLED, agent: "claude", reason: null, text: null, files: [], at: null, ...over });
  const previous = [prior({ text: "First.", reason: "Because." }), prior({ text: "Same.", reason: "Same.", agent: null }), prior({})];
  const earlier = view({ item: item({ reply: reply({ previous }) }) }).earlier;
  assert.deepEqual(earlier.map((turn) => [turn.who, turn.text]), [["claude", "First.\n\nBecause."], ["agent", "Same."], ["claude", "not_handled"]]);
});

test("the quote, the folded line and the notice are the record's own words", () => {
  const quoted = item({ context: { quote: "About <b>the</b> plan", prefix: null, suffix: null, heading: null, element: null, subject: null } });
  const shown = view({ item: quoted, notice: "Kept.", folded: true });
  assert.deepEqual([shown.quote, shown.line, shown.notice, shown.folded], ["About <b>the</b> plan", "About <b>the</b> plan", "Kept.", true]);
  assert.deepEqual([view().quote, view().line, view().notice], ["", "shorten this heading", ""]);
});

test("two lists of turns are the same when every word, name, time and file is", () => {
  const turn: TurnView = { who: "claude", at: null, text: "Done.", files: ["a.md"], loud: false };
  assert.equal(sameTurns([turn], [{ ...turn, files: ["a.md"] }]), true);
  assert.equal(sameTurns([], []), true);
  const others: readonly (readonly TurnView[])[] = [
    [],
    [turn, turn],
    [{ ...turn, who: "codex" }],
    [{ ...turn, at: "2026-10-12T12:00:00.000Z" }],
    [{ ...turn, text: "Done" }],
    [{ ...turn, files: [] }],
    [{ ...turn, files: ["b.md"] }],
    [{ ...turn, loud: true }]
  ];
  for (const other of others) assert.equal(sameTurns([turn], other), false, JSON.stringify(other));
});
