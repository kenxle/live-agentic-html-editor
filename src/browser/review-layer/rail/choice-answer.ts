/*
 * read-when: A choice card shows the wrong answer.
 */

import { CHOICE_MARKUP, isChoiceToken } from "../../../contract/choice.ts";
import type { StoredItem } from "../../../domain/values.ts";

export interface ChoiceButton {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}

export interface ChoiceGroupElement {
  getAttribute(name: string): string | null;
  getElementsByTagName(tag: "button"): Iterable<ChoiceButton>;
}

export interface ChoicePage {
  getElementsByClassName(name: string): Iterable<ChoiceGroupElement>;
}

function buttonWords(group: ChoiceGroupElement, answer: string): string {
  for (const button of group.getElementsByTagName("button")) {
    if (button.getAttribute("value") !== answer) continue;
    const words = (button.textContent ?? "").replace(/\s+/g, " ").trim();
    if (words) return words;
  }
  return "";
}

export function choiceAnswerText(item: StoredItem | null | undefined, page?: ChoicePage | null): string {
  const press = item?.choice;
  if (!press || typeof press.answer !== "string") return "";
  const name = press.group;
  if (!page || !isChoiceToken(name)) return press.answer;
  const groups = Array.from(page.getElementsByClassName(CHOICE_MARKUP.GROUP_CLASS)).filter(
    (group) => group.getAttribute(CHOICE_MARKUP.NAME_ATTR) === name
  );
  const only = groups.length === 1 ? groups[0] : undefined;
  return (only && buttonWords(only, press.answer)) || press.answer;
}
