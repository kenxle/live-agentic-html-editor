/*
 * read-when: A comment's words, state or revision are wrong after typing, sending or leaving it.
 */

import { validateItem } from "../../../contract/item-check.ts";
import { STATE } from "../../../contract/record.ts";
import type { Item, SlideContext } from "../../../contract/record.ts";
import { bumpRev } from "../../../domain/item-revisions.ts";
import { isDraft, isReady } from "../../../domain/item-status.ts";
import { nowIso } from "../../../domain/mint.ts";
import type { ChangeNote, CommentRecords, Kept } from "./comment-records.ts";

export interface CommentSession {
  item: () => Item;
  type: (words: string) => Item;
  send: () => Item | null;
  settle: () => Item | null;
  leave: () => Item | null;
}

type Sent = "sent" | "new" | "unknown";

export function createCommentSession(options: {
  readonly item: Item;
  readonly records: Pick<CommentRecords, "current" | "save" | "revisionUnsent">;
  readonly slide: (() => SlideContext | null) | null;
}): CommentSession {
  const { records } = options;
  let last = options.item;
  let committed = last.note ?? "";
  let sent: Sent = !isDraft(last) ? "sent" : records.revisionUnsent(last.id) ? "new" : "unknown";
  let wasReady = isReady(last);
  let kept: Kept = "saved";
  let slide: SlideContext | null | undefined;

  const base = (): Item => {
    const stored = records.current(last.id);
    if (!stored) return last;
    const context = last.context.slide ? { ...stored.context, slide: last.context.slide } : stored.context;
    return { ...stored, note: last.note, context };
  };

  const save = (item: Item, event: "typed" | "reworded" | "ready", note?: ChangeNote): boolean => {
    kept = records.save(item, event, note);
    return kept === "saved";
  };

  const type = (words: string): Item => {
    const current = base();
    if (options.slide && slide === undefined && words.trim()) slide = options.slide();
    const next: Item = {
      ...current,
      note: words,
      context: slide ? { ...current.context, slide } : current.context,
      state: wasReady ? (words === committed ? STATE.READY : STATE.DRAFT) : current.state,
      updated_at: nowIso()
    };
    const withdrawn = isReady(current) && next.state === STATE.DRAFT;
    last = next;
    save(next, "typed", withdrawn ? { withdrawnFromReady: true } : undefined);
    return next;
  };

  const settle = (): Item | null => {
    if (kept === "refused" && !save(base(), "typed")) return null;
    const current = base();
    const words = current.note ?? "";
    if (sent !== "sent" || words === committed) return current;
    const next = bumpRev(current, {});
    if (!save(next, "reworded")) return null;
    committed = words;
    last = next;
    return next;
  };

  const send = (): Item | null => {
    if (!(last.note ?? "").trim()) return null;
    const settled = settle();
    if (!settled) return null;
    const current = sent === "unknown" ? bumpRev(settled, {}) : settled;
    const next: Item = { ...current, state: STATE.READY, updated_at: nowIso() };
    validateItem(next);
    if (!save(next, "ready")) return null;
    committed = next.note ?? "";
    sent = "sent";
    wasReady = true;
    last = next;
    return next;
  };

  return {
    item: () => records.current(last.id) ?? last,
    type,
    send,
    settle,
    leave: () => {
      const words = last.note ?? "";
      return wasReady && words !== committed && words.trim() ? send() : settle();
    }
  };
}
