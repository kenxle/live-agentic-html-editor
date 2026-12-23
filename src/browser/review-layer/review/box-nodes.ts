/*
 * read-when: Changing which nodes the comment box is made of, or a box in the rail has no styles.
 */

import { markChrome } from "../../../contract/markers.ts";
import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { BOX_CLASS, BOX_STYLE, INPUT_CLASS } from "./box-styles.ts";

export interface BoxNodes {
  readonly node: HTMLDivElement;
  readonly grip: HTMLDivElement;
  readonly input: HTMLTextAreaElement;
}
export interface BoxButtons {
  readonly remove: HTMLButtonElement;
  readonly send: HTMLButtonElement;
}

const STYLE_MARK = "data-lahe-box-style";

export function styleOwnRoot(page: Document, inside: HTMLElement): void {
  const root = inside.getRootNode();
  if (root === page || !(root instanceof ShadowRoot)) return;
  if (root.querySelector("style[" + STYLE_MARK + "]")) return;
  const style = page.createElement("style");
  style.setAttribute(STYLE_MARK, "");
  style.textContent = BOX_STYLE;
  root.append(style);
}

function actionButton(page: Document, label: string, className: string, act: string, run: () => void): HTMLButtonElement {
  const button = page.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("data-lahe-act", act);
  button.textContent = label;
  markChrome(button);
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    run();
  });
  return button;
}

export function boxNodes(page: Document, item: Item, placement: "anchored" | "inline"): BoxNodes {
  const node = page.createElement("div");
  node.className = BOX_CLASS;
  markChrome(node);
  node.setAttribute("data-lahe-item", item.id);
  node.setAttribute("data-lahe-placement", placement);

  const grip = page.createElement("div");
  grip.className = "lahe-comment-grip";
  grip.setAttribute("data-lahe-grip", "");
  grip.setAttribute("aria-hidden", "true");
  grip.setAttribute("title", "Drag to move this box");
  markChrome(grip);
  node.append(grip);

  const quoted = item.context.quote;
  if (quoted) {
    const quote = page.createElement("p");
    quote.className = "lahe-comment-quote";
    quote.textContent = quoted;
    node.append(quote);
  }

  const input = page.createElement("textarea");
  input.className = INPUT_CLASS;
  input.setAttribute("spellcheck", "false");
  input.setAttribute("rows", "3");
  input.setAttribute("placeholder", item.kind === KIND.NOTE ? "Not tied to any passage" : "What should change here?");
  input.value = item.note ?? "";
  node.append(input);
  return { node, grip, input };
}

export function boxButtons(
  page: Document,
  box: HTMLElement,
  run: { readonly remove: () => void; readonly send: () => void }
): BoxButtons {
  const row = page.createElement("div");
  row.className = "lahe-comment-acts";
  const remove = actionButton(page, "Delete", "lahe-comment-act lahe-comment-act--quiet", "delete", run.remove);
  const send = actionButton(page, "Send", "lahe-comment-act", "send", run.send);
  row.append(remove, send);
  box.append(row);
  return { remove, send };
}
