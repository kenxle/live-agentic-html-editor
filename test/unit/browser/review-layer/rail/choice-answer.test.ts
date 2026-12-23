/*
 * read-when: A test of which words a choice card shows fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { choiceAnswerText } from "../../../../../src/browser/review-layer/rail/choice-answer.ts";
import type { ChoiceButton, ChoiceGroupElement, ChoicePage } from "../../../../../src/browser/review-layer/rail/choice-answer.ts";
import { isChoiceToken } from "../../../../../src/contract/choice.ts";
import type { ChoiceToken } from "../../../../../src/contract/choice.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { StoredItem } from "../../../../../src/domain/values.ts";

export function domTypesFit(doc: Document): string {
  return choiceAnswerText(null, doc);
}

function button(value: string, words: string): ChoiceButton {
  return { textContent: words, getAttribute: (name) => (name === "value" ? value : null) };
}

function group(name: string, ...buttons: readonly ChoiceButton[]): ChoiceGroupElement {
  return { getAttribute: (attr) => (attr === "data-choice" ? name : null), getElementsByTagName: () => buttons };
}

function pageOf(...groups: readonly ChoiceGroupElement[]): ChoicePage {
  return { getElementsByClassName: (name) => (name === "choice" ? groups : []) };
}

const token = (value: string): ChoiceToken | null => (isChoiceToken(value) ? value : null);

const press = (name: string, answer: string): StoredItem => ({
  id: "itm_choice",
  rev: 1,
  kind: KIND.CHOICE,
  state: STATE.READY,
  page_origin: "",
  page_path: "",
  choice: { group: token(name), answer: token(answer) }
});

const page = pageOf(group("plan", button("a", "Keep  the\n old one"), button("b", "Ship it")), group("other", button("a", "No")));

test("the card uses the words of the button the reviewer pressed", () => {
  assert.equal(choiceAnswerText(press("plan", "a"), page), "Keep the old one");
  assert.equal(choiceAnswerText(press("plan", "b"), page), "Ship it");
});

test("with no single group of that name, or no words, it falls back to the value", () => {
  assert.equal(choiceAnswerText(press("missing", "a"), page), "a");
  assert.equal(choiceAnswerText(press("plan", "c"), page), "c");
  assert.equal(choiceAnswerText(press("twice", "a"), pageOf(group("twice", button("a", "x")), group("twice", button("a", "y")))), "a");
  assert.equal(choiceAnswerText(press("plan", "a"), pageOf(group("plan", button("a", "  ")))), "a");
  assert.equal(choiceAnswerText(press("plan", "a"), null), "a");
  assert.equal(choiceAnswerText(press("bad name!", "a"), page), "a");
});

test("a record with no press says nothing", () => {
  assert.equal(choiceAnswerText(null, page), "");
  assert.equal(choiceAnswerText({ ...press("plan", "a"), choice: null }, page), "");
});

test("the page is asked for its groups by the class, not searched by a selector", () => {
  const asked: string[] = [];
  choiceAnswerText(press("plan", "a"), {
    getElementsByClassName: (name) => {
      asked.push(name);
      return [];
    }
  });
  assert.deepEqual(asked, ["choice"]);
});
