/*
 * read-when: Changing what a choice press's card holds.
 */

import type { Item } from "../../../../contract/record.ts";
import { reviewerNote } from "../../../../domain/page-check.ts";
import { choiceAnswerText } from "../choice-answer.ts";
import { setAttribute, setHidden, setText } from "../elements.ts";
import type { ActiveRow } from "./active-row.ts";
import type { RowPort } from "./active-types.ts";
import { createRowParts } from "./row-parts.ts";

export function createChoiceRow(port: RowPort, item: Item): ActiveRow {
  const { make, page } = port;
  const answer = make("p", "lahe-rail-answer", "");
  setAttribute(answer, "data-lahe-choice-answer", "");
  const value = make("span", "lahe-rail-answer__value", "");
  const said = make("span", "lahe-rail-answer__note", "");
  said.hidden = true;
  answer.appendChild(value);
  answer.appendChild(said);
  const parts = createRowParts(port, item, {
    bubble: answer,
    cross: "Delete this answer",
    look: { placeholder: "Add a message", label: "Add a message to this answer" }
  });

  return {
    node: parts.node,
    draw: (next) => {
      setText(value, choiceAnswerText(next, page));
      const words = reviewerNote(next) ?? "";
      setText(said, words);
      setHidden(said, !words);
      parts.drawBox(next);
      setHidden(parts.cross, Boolean(next.reply));
      parts.drawTurn(next);
      setAttribute(parts.node, "data-state", next.state);
    },
    lock: () => {
      parts.box.paint();
    }
  };
}
