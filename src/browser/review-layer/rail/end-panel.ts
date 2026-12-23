/*
 * read-when: Changing the question before a review ends.
 */

import { createDetails, maker } from "./elements.ts";
import { END_REVIEW, unfinishedSentence } from "./end-review-words.ts";
import type { EndAnswer, EndOutcome, EndPrompt } from "./rail-types.ts";

export interface EndPanel {
  readonly node: HTMLElement;
  ask(prompt: EndPrompt): Promise<EndAnswer>;
  isRunning(): boolean;
  drop(): void;
}

const UNASKED: EndAnswer = { confirmed: false, result: null };

interface Asking {
  readonly answer: Promise<EndAnswer>;
  readonly settle: (answer: EndAnswer) => void;
  readonly run: EndPrompt["run"];
}

export function createEndPanel(doc: Document, shown: (open: boolean) => void): EndPanel {
  const make = maker(doc);
  const node = make("div", "endpanel");
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", END_REVIEW.TITLE);
  node.setAttribute("data-shown", "false");
  const title = make("div", "endpanel__title", END_REVIEW.TITLE);
  const what = make("div", "endpanel__what", "");
  const kept = make("div", "endpanel__kept", END_REVIEW.KEPT);
  const details = createDetails(doc);
  details.fill([]);
  const actions = make("div", "endpanel__acts");

  function control(className: string, text: string): HTMLButtonElement {
    const button = doc.createElement("button");
    button.className = className;
    button.textContent = text;
    button.setAttribute("type", "button");
    actions.appendChild(button);
    return button;
  }

  const go = control("endpanel__go", END_REVIEW.CONFIRM);
  const no = control("endpanel__no", END_REVIEW.CANCEL);
  for (const part of [title, what, kept, details.node, actions]) node.appendChild(part);

  let asking: Asking | null = null;
  let running = false;

  function settle(answer: EndAnswer): void {
    const open = asking;
    asking = null;
    open?.settle(answer);
  }

  function cancel(): void {
    if (running) return;
    node.setAttribute("data-shown", "false");
    shown(false);
    settle(UNASKED);
  }

  function paint(result: EndOutcome): void {
    running = false;
    title.textContent = result.ok ? END_REVIEW.ENDED_TITLE : END_REVIEW.TITLE;
    what.textContent = result.message || (result.ok ? END_REVIEW.ENDED : END_REVIEW.FAILED);
    kept.textContent = "";
    details.fill([result.detail]);
    go.hidden = result.ok;
    go.disabled = false;
    go.textContent = END_REVIEW.CONFIRM;
    no.disabled = false;
    no.textContent = END_REVIEW.CLOSE;
    settle({ confirmed: true, result });
  }

  function failed(error: unknown): void {
    paint({ ok: false, message: END_REVIEW.FAILED, detail: error instanceof Error ? error.message : String(error) });
  }

  go.addEventListener("click", () => {
    if (running) return;
    running = true;
    go.disabled = true;
    no.disabled = true;
    go.textContent = END_REVIEW.WORKING;
    const run = asking?.run;
    try {
      void Promise.resolve(run ? run() : { ok: true, message: END_REVIEW.ENDED }).then(paint, failed);
    } catch (error) {
      failed(error);
    }
  });
  no.addEventListener("click", cancel);
  node.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
  });

  return {
    node,
    ask: (prompt) => {
      if (asking) return asking.answer;
      title.textContent = END_REVIEW.TITLE;
      what.textContent = unfinishedSentence(prompt);
      kept.textContent = END_REVIEW.KEPT;
      details.fill([]);
      go.textContent = END_REVIEW.CONFIRM;
      go.hidden = false;
      go.disabled = false;
      no.textContent = END_REVIEW.CANCEL;
      no.disabled = false;
      node.setAttribute("data-shown", "true");
      shown(true);
      no.focus();
      let settleAnswer: (answer: EndAnswer) => void = () => undefined;
      const answer = new Promise<EndAnswer>((resolve) => {
        settleAnswer = resolve;
      });
      asking = { answer, settle: settleAnswer, run: prompt.run };
      return answer;
    },
    isRunning: () => running,
    drop: () => {
      running = false;
      settle(UNASKED);
    }
  };
}
