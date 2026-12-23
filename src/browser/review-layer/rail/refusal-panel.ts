/*
 * read-when: Changing what a read-only window shows.
 */

import { describe } from "../../../contract/failures.ts";
import { createDetails, maker } from "./elements.ts";
import type { RefusalInfo } from "./rail-types.ts";

export interface RefusalPanel {
  readonly node: HTMLElement;
  show(info: RefusalInfo): void;
  hide(): void;
  pending(): void;
  nudge(): void;
}

const TAKE_OVER = "Review here instead";
const NUDGE_MS = 950;

export function createRefusalPanel(doc: Document, on: { takeover(): void; dismiss(): void }): RefusalPanel {
  const make = maker(doc);
  const node = make("div", "refusal");
  node.setAttribute("role", "note");
  const title = make("div", "refusal__title");
  const words = make("span");
  const dismiss = make("button", "refusal__x", "×");
  dismiss.setAttribute("type", "button");
  dismiss.setAttribute("aria-label", "Dismiss");
  dismiss.addEventListener("click", () => {
    on.dismiss();
  });
  title.appendChild(words);
  title.appendChild(dismiss);
  const reason = make("div", "refusal__reason", "");
  const button = doc.createElement("button");
  button.className = "refusal__btn";
  button.textContent = TAKE_OVER;
  button.setAttribute("type", "button");
  button.addEventListener("click", () => {
    on.takeover();
  });
  const details = createDetails(doc);
  for (const part of [title, reason, button, details.node]) node.appendChild(part);
  let nudged: number | undefined;

  function ready(hidden: boolean): void {
    button.disabled = false;
    button.textContent = TAKE_OVER;
    button.hidden = hidden;
  }

  return {
    node,
    show: (info) => {
      const older = info.refusedBy === "contract";
      words.textContent = older ? "This page is read-only" : describe("SECOND_WINDOW_REFUSED").message;
      reason.textContent = older ? (info.reason ?? "") : "";
      reason.hidden = !older;
      details.fill(older ? [] : [info.reason]);
      if (info.tried) details.node.open = true;
      ready(older);
      node.setAttribute("data-shown", "true");
    },
    hide: () => {
      node.querySelector<HTMLElement>(":focus")?.blur();
      node.removeAttribute("data-shown");
      details.node.open = false;
      ready(false);
    },
    pending: () => {
      button.disabled = true;
      button.textContent = "Moving the review here…";
    },
    nudge: () => {
      node.scrollIntoView({ block: "nearest" });
      node.removeAttribute("data-nudge");
      const view = doc.defaultView;
      const flag = (): void => {
        node.setAttribute("data-nudge", "true");
      };
      if (view) view.requestAnimationFrame(flag);
      else flag();
      view?.clearTimeout(nudged);
      nudged = view?.setTimeout(() => {
        node.removeAttribute("data-nudge");
      }, NUDGE_MS);
    }
  };
}
