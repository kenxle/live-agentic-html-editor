/*
 * read-when: Changing what a comment's card holds in the Active tab.
 */

import { STATE } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { setAttribute, setHidden, setText } from "../elements.ts";
import { paintSendButton } from "../send-button.ts";
import type { RowPort } from "./active-types.ts";
import { createRowParts } from "./row-parts.ts";

export interface ActiveRow {
  readonly node: HTMLElement;
  draw(item: Item): void;
  lock(): void;
}

function isBeingTypedIn(note: HTMLElement): boolean {
  const root = note.getRootNode();
  return "activeElement" in root && root.activeElement === note;
}

export function createActiveRow(port: RowPort, item: Item): ActiveRow {
  const { make, comments, rail } = port;
  const id = item.id;
  const note = make("p", "lahe-rail-note", "");
  const parts = createRowParts(port, item, { bubble: note, cross: "Delete this comment" });
  comments.attachNoteEditor(id, note);
  let answered = false;
  let send: HTMLElement | null = null;

  function setEditable(): void {
    if (answered && isBeingTypedIn(note)) return;
    comments.setNoteEditorEnabled(id, !answered);
  }

  function drawSend(wanted: boolean): void {
    if (wanted && !send) {
      send = make("button", "cardact", "Send");
      setAttribute(send, "data-lahe-act", "send");
      setAttribute(send, "type", "button");
      paintSendButton(send, rail.isHeld(), "Send");
      send.addEventListener("click", () => {
        (comments.boxFor(id) ?? comments.editInPlace(id, note))?.commit();
      });
      parts.actions.appendChild(send);
    } else if (!wanted && send) {
      send.remove();
      send = null;
    }
  }

  return {
    node: parts.node,
    draw: (next) => {
      const words = next.note ?? "";
      if (!isBeingTypedIn(note)) setText(note, words);
      setAttribute(note, "data-empty", words ? "false" : "true");
      answered = Boolean(next.reply);
      setEditable();
      parts.drawBox(next);
      setHidden(parts.cross, answered);
      drawSend(next.state === STATE.DRAFT && words.trim() !== "");
      parts.drawTurn(next);
      setAttribute(parts.node, "data-state", next.state);
    },
    lock: () => {
      setEditable();
      parts.box.paint();
    }
  };
}
