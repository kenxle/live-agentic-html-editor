/*
 * read-when: The dot shows the wrong shape, or its tip misbehaves.
 */

import { AGENT_LIVENESS } from "../../../contract/agent-liveness.ts";
import type { CopyResult } from "./clipboard.ts";
import { maker, setAttribute, setText } from "./elements.ts";
import type { StatusView } from "./status-words.ts";

export interface StatusDot {
  readonly node: HTMLElement;
  readonly row: HTMLElement;
  draw(view: StatusView): void;
}

const SHOWN_WORDS = 70;

function copiedNote(text: string): string {
  const words = text.replace(/\s+/g, " ").trim();
  const start = words.length > SHOWN_WORDS ? words.slice(0, SHOWN_WORDS).replace(/\s+\S*$/, "") + "..." : words;
  return "Message copied to clipboard: " + start;
}

export function drawMark(mark: HTMLElement, view: StatusView): void {
  setAttribute(mark, "data-status", view.status ?? "");
  setAttribute(mark, "data-agent", view.agentState ?? "");
  setAttribute(mark, "data-loud", view.loud ? "true" : "");
}

export function createStatusDot(doc: Document, copy: () => Promise<CopyResult> | null): StatusDot {
  const make = maker(doc);
  const node = make("span", "markwrap");
  const mark = make("span", "mark");
  mark.setAttribute("aria-hidden", "true");
  node.appendChild(mark);
  const row = make("div", "statusline");
  const status = make("div", "status");
  status.setAttribute("role", "status");
  const words = make("span", "status__text");
  status.appendChild(words);
  row.appendChild(status);

  let tip = "";
  let note: string | null = null;

  function drawTip(): void {
    setAttribute(node, "data-lahe-tip", note ?? tip);
  }

  node.addEventListener("click", () => {
    void copy()?.then((result) => {
      note = result.ok ? copiedNote(result.text) : AGENT_LIVENESS.PROMINENT.COPY_FAILED;
      drawTip();
    });
  });
  node.addEventListener("mouseleave", () => {
    note = null;
    drawTip();
  });

  return {
    node,
    row,
    draw: (view) => {
      drawMark(mark, view);
      drawMark(status, view);
      setText(words, view.text);
      setAttribute(status, "title", view.title);
      setAttribute(node, "data-lahe-copy", view.copies === null ? "false" : "true");
      tip = view.tip;
      drawTip();
    }
  };
}
