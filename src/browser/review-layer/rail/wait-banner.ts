/*
 * read-when: Changing the banner about comments that wait.
 */

import { AGENT_LIVENESS } from "../../../contract/agent-liveness.ts";
import type { CopyResult } from "./clipboard.ts";
import { maker, setAttribute, setText } from "./elements.ts";
import type { BannerView } from "./status-words.ts";

export interface WaitBanner {
  readonly node: HTMLElement;
  draw(view: BannerView, copied: CopyResult | null): void;
}

export function createWaitBanner(doc: Document, copy: () => void): WaitBanner {
  const make = maker(doc);
  const words = AGENT_LIVENESS.PROMINENT;
  const node = make("div", "late");
  node.setAttribute("role", "alert");
  node.setAttribute("data-lahe-late-banner", "true");
  const title = make("div", "late__title");
  const check = make("div", "late__check");
  const button = make("button", "late__btn", words.HANDOFF_BUTTON);
  button.setAttribute("type", "button");
  button.addEventListener("click", copy);
  const note = make("div", "late__note");
  note.setAttribute("aria-live", "polite");
  const message = make("div", "late__message");
  node.append(title, check, button, note, message);

  return {
    node,
    draw: (view, copied) => {
      setAttribute(node, "data-shown", view.shown ? "true" : "");
      setText(title, view.text);
      setText(check, view.check);
      setText(note, copied === null ? "" : copied.ok ? words.COPIED : words.COPY_FAILED);
      setText(message, view.message);
      setAttribute(message, "data-shown", copied?.ok === false ? "true" : "");
    }
  };
}
