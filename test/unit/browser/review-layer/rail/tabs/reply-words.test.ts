/*
 * read-when: Changing src/browser/review-layer/rail/tabs/reply-words.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aboutLine,
  agentName,
  agentText,
  agentTurn,
  clip,
  followUpNotice,
  noticeOf,
  reviewerWords,
  staleNotice,
  toastLabel,
  toastText,
  waitingSentence
} from "../../../../../../src/browser/review-layer/rail/tabs/reply-words.ts";
import { STATE, TOOL_ROUND } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { closeItem } from "../../../../../../src/domain/lifecycle.ts";
import { PAGE_CHECK_STAMP_NOTE, pageCheckReopenOf } from "../../../../../../src/domain/page-check.ts";
import { continueOnto } from "../../../../../../src/domain/thread.ts";
import { aChoice } from "../../../../domain/support/items.ts";
import { FIRST_AT, LATER_AT, answer, answered, comment, fixtures, flagged, question, refusal } from "./tab-fixtures.ts";

const LONG = "x".repeat(25_000);

function toolRound(): Item {
  return pageCheckReopenOf(answered(comment(), answer()), PAGE_CHECK_STAMP_NOTE, FIRST_AT, TOOL_ROUND.PAGE_CHECK_STAMP);
}

test("an agent that gives no name is called agent, and a very long name is cut where it shows", () => {
  assert.equal(agentName(answer()), "claude");
  assert.equal(agentName(answer({ agent: null })), "agent");
  assert.equal(agentName(null), "agent");
  assert.match(agentName(answer({ agent: LONG })), /^x{400} \[\.\.\. bounded here/);
});

test("the current answer is the agent's words, the reason standing in for them", () => {
  const item = answered(comment(), answer({ text: "Shortened it.", files: ["a.md"] }));
  assert.deepEqual(agentTurn(item), {
    status: "handled",
    agent: "claude",
    reason: null,
    text: "Shortened it.",
    files: ["a.md"],
    at: FIRST_AT
  });
  assert.equal(agentTurn(answered(comment(), refusal()))?.text, "no such file");
  assert.equal(agentTurn(answered(comment(), refusal()))?.reason, "no such file");
  assert.match(agentTurn(answered(comment(), answer({ text: LONG })))?.text ?? "", /5000 more characters/);
});

test("agent text is cut with its mark in sight, and no text is empty", () => {
  assert.equal(agentText("<b>which</b> heading?"), "<b>which</b> heading?");
  assert.match(agentText(LONG), /5000 more characters/);
  assert.equal(agentText(null), "");
});

test("an answer with no words says what was done, by kind, and nothing when the page did not show it", () => {
  assert.equal(agentTurn(answered(comment(), answer()))?.text, "claude did this.");
  assert.equal(agentTurn(answered(fixtures.edit(), answer()))?.text, "claude carried this change into the source.");
  const held = { ...answered(fixtures.edit(), answer()), state: STATE.READY, handled_not_on_page: true };
  assert.equal(agentTurn(held), null);
  assert.equal(agentTurn({ ...held, reply: answer({ text: "Saved." }) })?.text, "Saved.");
});

test("no answer, a question and a tool round have no current answer to draw", () => {
  assert.equal(agentTurn(comment()), null);
  assert.equal(agentTurn(answered(comment(), question())), null);
  assert.equal(agentTurn(answered(toolRound(), flagged({ at: LATER_AT }))), null);
});

test("four kinds of record ask for a line on their card, and the rest leave it alone", () => {
  const item = comment();
  assert.equal(noticeOf(item), undefined);
  assert.equal(noticeOf(answered(item, answer())), undefined);
  assert.equal(noticeOf(closeItem(item, FIRST_AT)), "You marked this done.");
  assert.equal(
    noticeOf({ ...item, reply: answer(), handled_not_on_page: true }),
    "claude says this is done, but I could not find the change on your page. It is still open."
  );
  const asked = fixtures.proofreadQuestion();
  assert.equal(noticeOf(continueOnto(asked, asked, { note: "Keep mine as written. No changes." })), "Waiting on the agent");
});

test("a tool round takes the card's line away, and only a refusal of it is said", () => {
  assert.equal(noticeOf(toolRound()), null);
  assert.equal(noticeOf(answered(toolRound(), flagged({ at: LATER_AT }))), null);
  assert.equal(
    noticeOf(answered(toolRound(), refusal({ reason: "a plugin writes it" }))),
    "The agent could not carry the id into the source: a plugin writes it"
  );
  assert.equal(
    noticeOf(answered(toolRound(), refusal({ reason: null, text: "a plugin writes it" }))),
    "The agent could not carry the id into the source: a plugin writes it"
  );
  assert.equal(noticeOf(answered(toolRound(), refusal({ reason: "  " }))), "The agent could not carry the id into the source.");
});

test("the notices for an older answer and for a sent follow-up", () => {
  assert.equal(staleNotice("claude"), "claude answered an older version of this, so it is still open. Nothing was lost.");
  assert.equal(followUpNotice(false), "Follow-up saved. It is on its way to the agent.");
  assert.equal(followUpNotice(true), "Follow-up saved. It waits with your other held messages.");
});

test("the reviewer's words are their note, with the change of a comment that carries one", () => {
  assert.equal(reviewerWords(comment(), null), "shorten this heading");
  assert.equal(reviewerWords(comment({ change: "by half" }), null), "shorten this heading\nby half");
  assert.equal(reviewerWords(comment({ change: "shorten this heading" }), null), "shorten this heading");
  assert.equal(reviewerWords(comment({ note: null, change: "by half" }), null), "by half");
  assert.equal(reviewerWords(fixtures.edit({ note: null }), null), "", "an edit's own row says the change");
  assert.equal(reviewerWords(toolRound(), null), "shorten this heading", "never the tool's sentence");
});

test("a choice says the pressed button's words, then what was added", () => {
  const page = {
    getElementsByClassName: () => [
      {
        getAttribute: () => "lesson-css-counter",
        getElementsByTagName: () => [{ textContent: " Promote  it ", getAttribute: () => "promote" }]
      }
    ]
  };
  assert.equal(reviewerWords(aChoice(), page), "Promote it");
  assert.equal(reviewerWords(aChoice({ note: "after May" }), page), "Promote it\nafter May");
  assert.equal(reviewerWords(aChoice(), null), "promote");
});

test("the label names the status in plain words", () => {
  assert.equal(toastLabel(question()), "Question");
  assert.equal(toastLabel(refusal()), "Not done");
  assert.equal(toastLabel(flagged({ agent: "codex" })), "codex says");
  assert.equal(toastLabel(flagged({ agent: null })), "agent says");
});

test("a toast says what the agent said, cut on a word, and what happened when it said nothing", () => {
  assert.equal(toastText(flagged({ text: "Made it." })), "Made it.");
  assert.equal(toastText(refusal()), "no such file");
  assert.equal(toastText(question({ text: null })), "claude has a question about this.");
  assert.equal(toastText(refusal({ reason: null })), "claude did not do this one.");
  assert.equal(toastText(answer()), "claude answered this.");
  const long = toastText(flagged({ text: "word ".repeat(400) }));
  assert.ok(long.length <= 1203 && long.endsWith("word..."), String(long.length));
});

test("a toast names the passage, the run's own line, the edit's sentence, or the note, in one line of 120", () => {
  const quoted = comment();
  assert.equal(aboutLine({ ...quoted, context: { ...quoted.context, quote: "Our  mission\nhere" } }), "Our mission here");
  assert.equal(aboutLine({ ...quoted, context: { ...quoted.context, quote: null } }), "shorten this heading");
  assert.equal(aboutLine(fixtures.edit({ change: "sentence case" })), "sentence case");
  assert.match(aboutLine(fixtures.proofreadQuestion()), /^(New text|Edit of) /);
  assert.ok(aboutLine({ ...quoted, context: { ...quoted.context, quote: "a word ".repeat(60) } }).length <= 123);
});

test("text is cut to length on a word, and says it was cut", () => {
  const cut = clip("one two three four five six seven eight nine ten eleven twelve", 20);
  assert.equal(cut, "one two three four...");
  assert.equal(clip("  spaced   out  ", 40), "spaced out");
  assert.equal(clip("a" + "b".repeat(40), 20), "a" + "b".repeat(19) + "...");
  assert.equal(clip(null, 10), "");
});

test("the count says replies and questions in words a person reads at a glance", () => {
  const cases: readonly [number, number, string][] = [
    [0, 0, ""],
    [1, 0, "1 reply is waiting."],
    [1, 1, "1 reply is waiting, and it is a question."],
    [2, 0, "2 replies are waiting."],
    [2, 1, "2 replies are waiting, 1 of them is a question."],
    [2, 2, "2 replies are waiting, and they are all questions."],
    [4, 2, "4 replies are waiting, 2 of them are questions."]
  ];
  for (const [total, questions, words] of cases) assert.equal(waitingSentence({ total, questions }), words);
});
