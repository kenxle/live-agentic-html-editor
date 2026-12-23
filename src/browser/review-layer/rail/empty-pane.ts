/*
 * read-when: Changing what an empty rail says.
 */

import { FILE_TITLE_ATTR, FILE_TITLE_VALUE } from "../../../contract/markers.ts";
import { leavesAfter } from "../anchoring/blocks.ts";
import { emptyPageLines } from "./card-words.ts";
import { maker } from "./elements.ts";

export interface EmptyPane {
  readonly node: HTMLElement;
  draw(hasCards: boolean): void;
}

const START = "No unanswered or active threads. Check the done tab, or select some text and press Cmd-Shift-C.";

export function createEmptyPane(doc: Document): EmptyPane {
  const make = maker(doc);
  const node = make("div", "empty", START);
  let says: "plain" | "page" = "plain";
  let hadContent = false;

  function pageIsEmpty(): boolean {
    if (!hadContent) hadContent = leavesAfter<Node, Element>(doc.body, { parent: null, before: null }, 1).length > 0;
    return !hadContent;
  }

  function fileName(): string | null {
    return doc.querySelector("[" + FILE_TITLE_ATTR + "='" + FILE_TITLE_VALUE + "']")?.textContent ?? null;
  }

  function lines(): HTMLElement[] {
    return emptyPageLines(fileName()).map((line, at) => {
      const made = make("p", at === 0 ? "empty__title" : "empty__line", line);
      made.setAttribute("data-lahe-empty-line", "");
      return made;
    });
  }

  return {
    node,
    draw: (hasCards) => {
      if (hasCards) return;
      const next = pageIsEmpty() ? "page" : "plain";
      if (next === says) return;
      says = next;
      node.setAttribute("data-lahe-empty", next);
      if (next === "page") node.replaceChildren(...lines());
      else node.textContent = START;
    }
  };
}
