/*
 * read-when: Changing what a follow-up or a reopen does to the record.
 */

import { STATE } from "../../../../contract/record.ts";
import type { Item, ToolRoundName } from "../../../../contract/record.ts";
import { ACTOR, assertTransition } from "../../../../domain/lifecycle.ts";
import { appendNoteOnce, pageCheckReopenOf } from "../../../../domain/page-check.ts";
import { followUp, reopenIssue } from "../../../../domain/thread.ts";
import { toolRoundOf } from "../../../../domain/tool-round.ts";
import { PROOFREAD, keepMineRecord, proofreadOffer } from "./proofread.ts";
import type { RecordKeeper } from "./record-keeper.ts";
import { followUpNotice } from "./reply-words.ts";

export interface ReopenOptions {
  readonly note?: string | null;
  readonly notice?: string | null;
  readonly pageCheck?: boolean;
  readonly tool?: ToolRoundName | null;
}
export type Continued =
  | { readonly kind: "refused" }
  | { readonly kind: "sent"; readonly next: Item; readonly quiet: boolean; readonly notice: string | null };
export interface Continuing {
  followUp(id: string, words: string): Continued;
  answerProofread(id: string, answer: "use" | "keep"): Continued;
  reopen(id: string, options: ReopenOptions): Continued;
}

const REFUSED: Continued = { kind: "refused" };

function reopened(item: Item, options: ReopenOptions): Item {
  const note = options.note ?? "";
  if (options.pageCheck) return pageCheckReopenOf(item, note, null, options.tool ?? null);
  const next = reopenIssue(item);
  return note.trim() === "" ? next : { ...next, note: appendNoteOnce(next.note, note) };
}

export function createContinuing(port: {
  readonly records: RecordKeeper;
  readonly post: (item: Item) => boolean;
  readonly readDraft: (id: string) => string;
  readonly clearDraft: (id: string) => void;
  readonly isReadOnly: () => boolean;
  readonly isHeld: () => boolean;
}): Continuing {
  function send(item: Item, next: Item, notice: string): Continued {
    assertTransition(item.state, STATE.READY, ACTOR.REVIEWER);
    if (!port.post(next)) return REFUSED;
    port.records.keep(next);
    port.clearDraft(next.id);
    const quiet = toolRoundOf(next) !== null;
    return { kind: "sent", next, quiet, notice: quiet ? null : notice };
  }

  const answerable = (id: string): Item | null => (port.isReadOnly() ? null : port.records.item(id));

  return {
    followUp: (id, words) => {
      const item = answerable(id);
      if (!item?.reply || words.trim() === "") return REFUSED;
      return send(item, followUp(item, words), followUpNotice(port.isHeld()));
    },
    answerProofread: (id, answer) => {
      const item = answerable(id);
      const offer = item && proofreadOffer(item);
      if (!item || !offer) return REFUSED;
      const next = answer === "use" ? offer.useFixes : keepMineRecord(item);
      return next === null ? REFUSED : send(item, next, PROOFREAD.WAITING);
    },
    reopen: (id, options) => {
      const item = answerable(id);
      if (!item || port.readDraft(id).trim() !== "") return REFUSED;
      return send(item, reopened(item, options), options.notice || followUpNotice(port.isHeld()));
    }
  };
}
