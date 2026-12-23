/*
 * read-when: Changing the Hold button.
 */

import { maker, setAttribute, setText } from "./elements.ts";
import type { HeldNow } from "./held-queue.ts";

export interface HoldButton {
  readonly node: HTMLElement;
  draw(held: HeldNow): void;
}

const HOLD = "Hold sending messages";
const NOTHING_QUEUED = "Holding \u2014 nothing sends until you release";

function releaseLabel(count: number): string {
  if (count === 0) return "Send messages live";
  return "Send " + String(count) + " held message" + (count === 1 ? "" : "s");
}

export function createHoldButton(doc: Document, press: () => void): HoldButton {
  const make = maker(doc);
  const node = make("div", "holdrow");
  const button = make("button", "holdbtn");
  button.setAttribute("type", "button");
  const label = make("span", "holdbtn__label");
  button.appendChild(label);
  button.addEventListener("click", press);
  const count = make("span", "holdcount");
  count.setAttribute("aria-live", "polite");
  node.append(button, count);

  return {
    node,
    draw: (held) => {
      const words = held.on ? releaseLabel(held.count) : HOLD;
      setAttribute(button, "aria-pressed", String(held.on));
      setText(label, words);
      setAttribute(button, "aria-label", words);
      setText(count, !held.on ? "" : held.count === 0 ? NOTHING_QUEUED : "Holding, " + String(held.count) + " queued");
    }
  };
}
