/*
 * read-when: Changing what a comment's card and a choice press's card share: the turn, the cross or the box.
 */

import type { Item } from "../../../../contract/record.ts";
import { setAttribute, setText } from "../elements.ts";
import { captionTimeLabel, fullTime } from "../time-words.ts";
import { fillTurn } from "../turn.ts";
import type { Turn } from "../turn.ts";
import type { RowPort } from "./active-types.ts";
import { ADD_LOOK, createMessageBox } from "./message-box.ts";
import type { BoxLook, MessageBox } from "./message-box.ts";

export interface RowParts {
  readonly node: HTMLElement;
  readonly cross: HTMLElement;
  readonly actions: HTMLElement;
  readonly box: MessageBox;
  drawTurn(item: Item): void;
  drawBox(item: Item): void;
}

const writtenAt = (item: Item): string => item.updated_at || item.created_at;

export function createRowParts(
  port: RowPort,
  item: Item,
  words: { readonly bubble: HTMLElement; readonly cross: string; readonly look?: Partial<BoxLook> }
): RowParts {
  const { make, rail, store, reviewId, comments } = port;
  const id = item.id;
  const node = make("article", "lahe-rail-row");
  setAttribute(node, "data-lahe-item", id);
  setAttribute(node, "data-kind", item.kind);
  setAttribute(node, "data-lahe-active-row", "");

  const host = make("div", "lahe-rail-turn");
  const turn: Turn = fillTurn(host, make, { side: "you", who: "You", at: writtenAt(item), bubble: words.bubble });
  node.appendChild(host);
  let time = turn.time;

  const cross = make("button", "cardx", "×");
  setAttribute(cross, "data-lahe-act", "delete");
  setAttribute(cross, "type", "button");
  setAttribute(cross, "aria-label", words.cross);
  setAttribute(cross, "title", words.cross);
  cross.addEventListener("click", () => {
    comments.remove(id);
  });
  node.appendChild(cross);

  const actions = make("div", "cardacts");
  node.appendChild(actions);

  const box = createMessageBox(make, id, { ...ADD_LOOK, ...words.look }, {
    readDraft: () => store.readFollowupDraft(reviewId, id),
    writeDraft: (text) => {
      store.writeFollowupDraft(reviewId, id, text);
    },
    clearDraft: () => {
      store.clearFollowupDraft(reviewId, id);
    },
    onFailure: (failure) => {
      rail.failures.add(failure);
    },
    sendKey: () => store.readSendKey(),
    isHeld: () => rail.isHeld(),
    isReadOnly: port.isReadOnly,
    nudge: () => {
      rail.nudgeRefusal();
    },
    send: (text) => comments.appendToNote(id, text) !== null
  });
  node.appendChild(box.node);

  return {
    node,
    cross,
    actions,
    box,
    drawTurn: (next) => {
      const at = writtenAt(next);
      if (!at) return;
      if (!time) time = turn.cap.appendChild(make("time", "turn__time", ""));
      setText(time, captionTimeLabel(at));
      setAttribute(time, "datetime", at);
      setAttribute(time, "title", fullTime(at));
    },
    drawBox: (next) => {
      setAttribute(box.node, "data-answered", next.reply ? "true" : "false");
      box.show(!next.reply && next.state === "ready");
    }
  };
}
