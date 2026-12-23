/*
 * read-when: Changing how an agent's question looks on a card.
 */

import type { Item } from "../../../../contract/record.ts";
import { setAttribute, setHidden, setText } from "../elements.ts";
import { fillTurn } from "../turn.ts";
import type { MakeElement } from "../turn.ts";
import { PROOFREAD, proofreadOffer } from "./proofread.ts";
import type { FixView } from "./proofread.ts";
import { agentName, agentText } from "./reply-words.ts";
import { drawTurnTime } from "./turn-time.ts";

export interface QuestionNode {
  readonly node: HTMLElement;
  draw(item: Item): void;
  lock(readOnly: boolean): void;
}

function fixRow(make: MakeElement, fix: FixView): HTMLElement {
  const row = make("li", "lahe-fix");
  setAttribute(row, "data-lahe-fix", "");
  const from = make("span", "lahe-fix-from", fix.from);
  setAttribute(from, "data-lahe-fix-from", "");
  const to = make("span", "lahe-fix-to", fix.to);
  setAttribute(to, "data-lahe-fix-to", "");
  row.append(make("span", "lahe-fix-where", fix.where), from, " \u2192 ", to);
  return row;
}

export function createQuestionNode(make: MakeElement, id: string, answer: (which: "use" | "keep") => void): QuestionNode {
  const node = make("aside", "lahe-ask");
  setAttribute(node, "data-lahe-item", id);
  setAttribute(node, "role", "note");
  const text = make("p", "lahe-ask-text", "");
  const { cap, who } = fillTurn(node, make, {
    side: "agent",
    bubble: text,
    names: { cap: "lahe-ask-who", who: "lahe-ask-name" }
  });
  cap.insertBefore(make("span", "lahe-ask-dot"), who);
  const time = cap.appendChild(make("time", "turn__time lahe-ask-time", ""));

  const fixes = make("ol", "lahe-ask-fixes");
  setAttribute(fixes, "data-lahe-fixes", "");
  let fixesSay = "";

  const answers = make("div", "cardacts lahe-ask-acts");
  setAttribute(answers, "data-lahe-proofread", "");
  const answerButton = (act: string, label: string, which: "use" | "keep"): HTMLElement => {
    const button = answers.appendChild(make("button", "cardact", label));
    setAttribute(button, "type", "button");
    setAttribute(button, "data-lahe-act", act);
    button.addEventListener("click", () => {
      answer(which);
    });
    return button;
  };
  const use = answerButton("use-fixes", PROOFREAD.USE_LABEL, "use");
  const keep = answerButton("keep-mine", PROOFREAD.KEEP_LABEL, "keep");

  function drawFixes(next: readonly FixView[]): void {
    const says = JSON.stringify(next);
    if (says !== fixesSay) {
      fixesSay = says;
      fixes.textContent = "";
      for (const fix of next) fixes.appendChild(fixRow(make, fix));
    }
    if (next.length === 0) fixes.remove();
    else if (fixes.parentNode !== node) node.insertBefore(fixes, answers);
  }

  return {
    node,
    draw: (item) => {
      const reply = item.reply;
      setText(who, agentName(reply) + " is asking");
      setText(text, agentText(reply?.text ?? null));
      drawTurnTime(time, reply?.at ?? null);
      const offer = proofreadOffer(item);
      if (offer === null) {
        fixes.remove();
        answers.remove();
        return;
      }
      if (answers.parentNode !== node) node.appendChild(answers);
      drawFixes(offer.fixes);
      setHidden(use, offer.useFixes === null);
    },
    lock: (readOnly) => {
      for (const button of [use, keep]) setAttribute(button, "disabled", readOnly ? "" : null);
    }
  };
}
