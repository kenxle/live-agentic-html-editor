/*
 * read-when: Changing src/browser/review-layer/rail/tabs/thread-view.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { earlierWords, foldedRoundCount, roundStartsExpanded, threadView } from "../../../../../../src/browser/review-layer/rail/tabs/thread-view.ts";
import type { ArchivedReply, Item, ThreadRound } from "../../../../../../src/contract/record.ts";
import { TOOL_ROUND } from "../../../../../../src/contract/record.ts";
import { continueOnto } from "../../../../../../src/domain/thread.ts";
import { archived } from "../../../../domain/support/items.ts";
import { comment, fixtures } from "./tab-fixtures.ts";

function round(rev: number, agent: Partial<ArchivedReply> = {}, reviewer: Partial<ThreadRound["reviewer"]> = {}): ThreadRound {
  const minute = String(rev).padStart(2, "0");
  return {
    rev,
    reviewer: { note: "note " + String(rev), change: null, at: "2026-08-18T12:" + minute + ":00.000Z", ...reviewer },
    agent: archived({ text: "answer " + String(rev), at: "2026-08-18T12:" + minute + ":30.000Z", ...agent })
  };
}

const threaded = (thread: ThreadRound[], item: Item = comment()): Item => ({ ...item, rev: thread.length + 1, thread });
const texts = (item: Item): string[][] => (threadView(item)?.rounds ?? []).map((turns) => turns.map((turn) => turn.text));

test("the newest round is open, older ones fold once a thread is worth scrolling", () => {
  const plain = archived();
  assert.equal(roundStartsExpanded(plain, 0, 1), true);
  assert.equal(roundStartsExpanded(plain, 0, 2), true);
  assert.equal(roundStartsExpanded(plain, 1, 2), true);
  assert.equal(roundStartsExpanded(plain, 0, 3), false);
  assert.equal(roundStartsExpanded(plain, 1, 3), false);
  assert.equal(roundStartsExpanded(plain, 2, 3), true);
});

test("a round that needs an answer is never folded away by a rule about length", () => {
  assert.equal(roundStartsExpanded({ status: "question" }, 0, 6), true);
  assert.equal(roundStartsExpanded({ status: "not_handled" }, 0, 6), true);
  assert.equal(roundStartsExpanded({ status: null }, 0, 6), false);
  assert.equal(roundStartsExpanded(null, 0, 6), false);
});

test("only a leading run of old rounds folds, up to the first that needs an answer", () => {
  const asked = round(9, { status: "question" });
  assert.equal(foldedRoundCount([]), 0);
  assert.equal(foldedRoundCount([round(1), round(2)]), 0);
  assert.equal(foldedRoundCount([round(1), round(2), round(3)]), 2);
  assert.equal(foldedRoundCount([round(1), round(2), round(3), round(4), round(5)]), 4);
  assert.equal(foldedRoundCount([round(1), asked, round(2), round(3)]), 1);
  assert.equal(foldedRoundCount([asked, round(1), round(2)]), 0);
});

test("a record with no finished exchange has no thread", () => {
  assert.equal(threadView(comment()), null);
});

test("a round is the reviewer's note, then the answer, each with its name, time and files", () => {
  const view = threadView(threaded([round(1, { agent: "codex", files: ["a.md", 3, ""] })]));
  assert.deepEqual(view, {
    rounds: [
      [
        { side: "you", who: "You", at: "2026-08-18T12:01:00.000Z", text: "note 1", files: [] },
        { side: "agent", who: "codex", at: "2026-08-18T12:01:30.000Z", text: "answer 1", files: ["a.md"] }
      ]
    ],
    folded: 0,
    hiddenTurns: 0,
    pending: null
  });
});

test("the change is said with the note when it differs, but never on a run", () => {
  const changed = [round(1, {}, { change: "by half" })];
  assert.deepEqual(texts(threaded(changed)), [["note 1\nby half", "answer 1"]]);
  assert.deepEqual(texts(threaded([round(1, {}, { change: "note 1" })])), [["note 1", "answer 1"]]);
  assert.deepEqual(texts(threaded([round(1, {}, { note: null, change: "by half" })])), [["by half", "answer 1"]]);
  assert.deepEqual(texts(threaded(changed, fixtures.proofreadQuestion())), [["note 1", "answer 1"]]);
  assert.deepEqual(texts(threaded([round(1, {}, { note: null })])), [["answer 1"]], "nothing said, no turn");
});

test("an answer gives its reason after its words, and says what it did when it has neither", () => {
  const said = (agent: Partial<ArchivedReply>): string | undefined => texts(threaded([round(1, agent)]))[0]?.[1];
  assert.equal(said({ text: "No.", reason: "No source." }), "No.\n\nNo source.");
  assert.equal(said({ text: "No.", reason: "No." }), "No.");
  assert.equal(said({ text: null, reason: "No source." }), "No source.");
  assert.equal(said({ text: null, status: "handled" }), "Did this.");
  assert.equal(said({ text: null, status: "not_handled" }), "Did not do this.");
  assert.equal(said({ text: null, status: "question" }), "Asked a question.");
});

test("earlier answers to the same revision stand before the last one", () => {
  const twice = round(1, { text: "second", previous: [archived({ text: "first", agent: null }), archived({ text: null })] });
  assert.deepEqual(texts(threaded([twice])), [["note 1", "first", "Did this.", "second"]]);
  assert.equal(threadView(threaded([twice]))?.rounds[0]?.[1]?.who, "agent");
});

test("rounds come oldest first, and a tool round is drawn nowhere", () => {
  const tool: ThreadRound = { ...round(2), tool: TOOL_ROUND.PAGE_CHECK_STAMP };
  assert.deepEqual(texts(threaded([round(3), round(1), tool])), [
    ["note 1", "answer 1"],
    ["note 3", "answer 3"]
  ]);
  assert.deepEqual(threadView(threaded([tool]))?.rounds, []);
});

test("the folded line counts the messages behind it, not the rounds", () => {
  const view = threadView(threaded([round(1), round(2, { previous: [archived()] }), round(3)]));
  assert.equal(view?.folded, 2);
  assert.equal(view.hiddenTurns, 5);
  assert.equal(earlierWords(false, 5), "Show 5 earlier messages");
  assert.equal(earlierWords(false, 1), "Show 1 earlier message");
  assert.equal(earlierWords(true, 5), "Hide earlier messages");
});

test("a proofreading answer that waits for the agent stands after the rounds", () => {
  const asked = fixtures.proofreadQuestion();
  const sent = continueOnto(asked, asked, { note: "Keep mine as written. No changes." });
  const view = threadView(sent);
  assert.equal(view?.rounds.length, 1);
  assert.deepEqual(view.pending, {
    side: "you",
    who: "You",
    at: sent.updated_at,
    text: "Keep mine as written. No changes.",
    files: []
  });
});

test("markup in a name, a text or a file stays text, and long agent text is cut", () => {
  const markup = "<img onerror=alert(1)>";
  const turn = threadView(threaded([round(1, { agent: markup, text: markup, files: [markup] })]))?.rounds[0]?.[1];
  assert.deepEqual([turn?.who, turn?.text, turn?.files], [markup, markup, [markup]]);
  assert.match(texts(threaded([round(1, { text: "x".repeat(25_000) })]))[0]?.[1] ?? "", /5000 more characters/);
});
