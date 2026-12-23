/*
 * read-when: A caller needs a new comment operation, or comments do not come back after a remount or a takeover.
 */

import type { Failure } from "../../../contract/failures.ts";
import { emptyContext, emptyRegion } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { GESTURE, hintFor } from "../../../domain/gestures.ts";
import type { SendKey } from "../../../domain/gestures.ts";
import { paintQuoteOf } from "../../../domain/subject.ts";
import { resolve } from "../anchoring/anchor.ts";
import { withPageReading } from "../anchoring/reading-session.ts";
import { NAME } from "../protection/highlight-names.ts";
import { createHighlights, shared as sharedHighlights } from "../protection/highlight.ts";
import type { Highlights } from "../protection/highlight.ts";
import { shared as sharedStore } from "../storage/store.ts";
import { BOX_STYLE } from "./box-styles.ts";
import { createCardNotes } from "./card-notes.ts";
import { openCommentBox, openNoteSession } from "./comment-box.ts";
import type { BoxHost, CommentHandle, OpenBox } from "./comment-box.ts";
import { createCommentRecords } from "./comment-records.ts";
import type { CommentListener, CommentPage, CommentStore } from "./comment-records.ts";
import { createCommentSession } from "./comment-session.ts";
import { targetOfElement, targetOfSelection } from "./comment-target.ts";
import type { CommentTarget } from "./comment-target.ts";
import { createElementPick } from "./element-pick.ts";
import type { PickState } from "./element-pick.ts";
import { createPageGestures } from "./page-gestures.ts";
import type { PageGestures } from "./page-gestures.ts";
import { createPillOffer, offeredSelection } from "./pill-offer.ts";
import { repaintRange } from "./repaint-range.ts";
import { createSelectionPill } from "./selection-pill.ts";
import type { PillReport, PillStyleReport } from "./selection-pill.ts";
import { slideContextOf } from "./slide-context.ts";

export interface CommentsStore extends CommentStore {
  isHeld: (reviewId: string) => boolean;
  readSendKey: () => SendKey;
}
export interface CommentsOptions {
  readonly store?: CommentsStore;
  readonly reviewId: string;
  readonly page?: CommentPage | null;
  readonly document?: Document | null;
  readonly highlights?: Highlights;
  readonly onFailure?: (failure: Failure) => void;
  readonly onLeave?: () => void;
}
export interface Comments {
  readonly highlights: Highlights | null;
  onChange: (listener: CommentListener) => () => void;
  bind: (options?: { readonly page?: CommentPage }) => { readonly bound: boolean; readonly listeners: number };
  unbind: () => void;
  teardown: () => void;
  commentOnSelection: () => CommentHandle | null;
  commentOnElement: (element: Element | null) => CommentHandle | null;
  openBox: (options?: { readonly quote?: string; readonly range?: Range; readonly page?: CommentPage }) => CommentHandle;
  openNote: (options?: { readonly host?: HTMLElement; readonly focus?: boolean }) => CommentHandle;
  reopen: (id: string) => CommentHandle;
  editInPlace: (id: string, note?: HTMLElement) => CommentHandle | null;
  attachNoteEditor: (id: string, note: HTMLElement) => void;
  detachNoteEditor: (id: string) => boolean;
  setNoteEditorEnabled: (id: string, enabled: boolean) => void;
  refreshSendKeyLabels: () => void;
  appendToNote: (id: string, words: string) => Item | null;
  mintReadyNote: (words: string, page?: CommentPage) => Item | null;
  remove: (id: string) => boolean;
  unpaint: (id: string) => boolean;
  repaint: (id: string, known?: Item) => boolean;
  outstanding: () => readonly Item[];
  boxFor: (id: string) => CommentHandle | null;
  openBoxes: () => readonly CommentHandle[];
  focusedBox: () => CommentHandle | null;
  busyBoxes: () => readonly { readonly id: string }[];
  closeAll: () => void;
  replaceOpenBoxes: () => number;
  enterPickMode: () => PickState;
  exitPickMode: () => PickState;
  pickMode: () => PickState;
  selectionPopover: () => PillReport;
  selectionPopoverStyles: () => PillStyleReport;
}

const NOTE_LABEL = "Your comment. ";

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function elementAround(range: Range | undefined): Element | null {
  const node = range?.commonAncestorContainer;
  if (!node) return null;
  return isElement(node) ? node : node.parentElement;
}

export function createComments(options: CommentsOptions): Comments {
  const store: CommentsStore = options.store ?? sharedStore;
  const { reviewId, onLeave } = options;
  const view = typeof window === "undefined" ? null : window;
  const page = options.document !== undefined ? options.document : (view?.document ?? null);
  const highlights: Highlights | null =
    options.highlights ?? (page ? (page === view?.document ? sharedHighlights : createHighlights({ document: page })) : null);
  let defaultPage: CommentPage = options.page ?? {};
  const open = new Map<string, OpenBox>();
  const records = createCommentRecords({ store, reviewId, onFailure: options.onFailure ?? null });

  const surface = (): ShadowRoot | null => {
    if (!page || !highlights) return null;
    const { root } = highlights.surface();
    if (root) highlights.addSurfaceStyle("comments", BOX_STYLE);
    return root;
  };

  const boxes = (): OpenBox[] => [...open.values()];
  const focused = (): OpenBox | null => boxes().find((box) => box.node && box.holdsFocus()) ?? null;

  const pick = createElementPick({ document: page, surface });
  const pill = createSelectionPill({
    document: page,
    window: view,
    surface,
    run: (action) => {
      offer.withdraw();
      if (action === "comment") commentOnSelection();
    }
  });
  const offer = createPillOffer({
    clock: {
      setTimeout: (run, ms) => view?.setTimeout(run, ms) ?? 0,
      clearTimeout: (timer) => view?.clearTimeout(timer)
    },
    pill,
    isSelected: () => {
      const selection = view?.getSelection();
      return !!page && !!selection && selection.rangeCount > 0 && !selection.isCollapsed;
    },
    offered: () => (page && view ? offeredSelection(page, view) : null),
    isBusy: () => pick.isActive() || focused() !== null
  });

  const enterPickMode = (): PickState => {
    if (!page) return pick.state();
    offer.withdraw();
    return pick.start();
  };

  const unmount = (id: string): void => {
    open.delete(id);
    highlights?.setActive(id, false);
  };

  const host: BoxHost = {
    document: page,
    window: view,
    sendKey: () => store.readSendKey(),
    isHeld: () => store.isHeld(reviewId),
    surface,
    passage: (id) => highlights?.rangeFor(id) ?? null,
    remove: (id) => remove(id),
    closed: (id) => {
      const box = open.get(id);
      if (!box) return;
      const { item } = box;
      unmount(id);
      records.tell(item, "closed");
    },
    left: () => onLeave?.(),
    pick: {
      isActive: pick.isActive,
      start: () => {
        enterPickMode();
      },
      stop: () => {
        pick.stop();
      }
    }
  };

  const sessionFor = (item: Item, slide: boolean): ReturnType<typeof createCommentSession> =>
    createCommentSession({ item, records, slide: slide ? () => slideContextOf(page) : null });

  const known = (id: string, what: string): Item => {
    const item = records.current(id);
    if (!item) throw new Error("comments." + what + ": no item " + id + " in review " + reviewId);
    return item;
  };

  const show = (item: Item, range: Range | null, inside: HTMLElement | null, slide: boolean): OpenBox => {
    offer.withdraw();
    const box = openCommentBox({ session: sessionFor(item, slide), host, range, inside });
    open.set(item.id, box);
    if (range && highlights) highlights.paint(item.id, range, NAME.ACTIVE, paintQuoteOf(item));
    return box;
  };

  const needReview = (): void => {
    if (!reviewId) throw new Error("comments: a reviewId is required before a comment can be stored");
  };

  const comment = (target: Pick<CommentTarget, "region" | "context" | "element">, range: Range | null, at: CommentPage): OpenBox => {
    needReview();
    const item = records.mint(target, at);
    records.save(item, "opened");
    return show(item, range, null, false);
  };

  const commentOnSelection = (): CommentHandle | null => {
    const selection = view?.getSelection() ?? null;
    const target = page ? targetOfSelection(selection, page) : null;
    if (!target) return null;
    const box = comment(target, target.range, defaultPage);
    selection?.removeAllRanges();
    box.focus();
    return box;
  };

  const commentOnElement = (element: Element | null): CommentHandle | null => {
    if (!element || !page) return null;
    const target = targetOfElement(element, page);
    const box = comment(target, target.range, defaultPage);
    box.focus();
    return box;
  };

  const editInPlace = (id: string, note?: HTMLElement): CommentHandle | null => {
    const target = note ?? cardNotes.nodeOf(id);
    if (!target || !cardNotes.isAllowed()) return null;
    const already = open.get(id);
    if (already?.placement === "in-note") return already;
    already?.takeDown();
    const item = known(id, "editInPlace");
    offer.withdraw();
    const box = openNoteSession({ session: sessionFor(item, false), host, note: target });
    open.set(id, box);
    return box;
  };

  const cardNotes = createCardNotes({
    document: page,
    label: () => NOTE_LABEL + (hintFor(GESTURE.MARK_READY, store.readSendKey()) ?? ""),
    isAnswered: (id) => !!records.current(id)?.reply,
    onFocus: (id, node) => {
      editInPlace(id, node);
    },
    onDetach: (id) => {
      const box = open.get(id);
      if (box?.placement === "in-note") box.takeDown();
    }
  });

  const gestures: PageGestures | null = page
    ? createPageGestures({
        document: page,
        window: view,
        pick,
        offer,
        isTyping: () => focused() !== null,
        commentOnSelection: () => {
          commentOnSelection();
        },
        commentOnElement: (element) => {
          commentOnElement(element);
        }
      })
    : null;

  function remove(id: string): boolean {
    const box = open.get(id);
    if (box) {
      box.discard();
      unmount(id);
    }
    const removed = records.remove(id);
    if (removed) highlights?.clear(id);
    return removed;
  }

  const unbind = (): void => {
    gestures?.release();
    offer.reset();
    cardNotes.setAllowed(false);
  };

  const closeAll = (): void => {
    for (const box of boxes()) box.takeDown();
  };

  return {
    highlights,
    onChange: records.onChange,
    bind: (bindOptions) => {
      if (!gestures) return { bound: false, listeners: 0 };
      if (bindOptions?.page) defaultPage = bindOptions.page;
      const listeners = gestures.bind();
      cardNotes.setAllowed(true);
      return { bound: true, listeners };
    },
    unbind,
    teardown: () => {
      unbind();
      closeAll();
      cardNotes.detachAll();
      highlights?.teardown();
      pick.forget();
      pill.forget();
    },
    commentOnSelection,
    commentOnElement,
    openBox: (input) => {
      const context = { ...emptyContext(), quote: input?.quote ?? null };
      const target = { region: emptyRegion(), context, element: elementAround(input?.range) };
      return comment(target, input?.range ?? null, input?.page ?? defaultPage);
    },
    openNote: (input) => {
      needReview();
      const box = show(records.mintNote(defaultPage), null, input?.host ?? null, true);
      if (input?.focus !== false) box.focus();
      return box;
    },
    reopen: (id) => {
      const already = open.get(id);
      if (already) return already;
      const box = openCommentBox({
        session: sessionFor(known(id, "reopen"), false),
        host,
        range: highlights?.rangeFor(id) ?? null,
        inside: null
      });
      open.set(id, box);
      return box;
    },
    editInPlace,
    attachNoteEditor: cardNotes.attach,
    detachNoteEditor: cardNotes.detach,
    setNoteEditorEnabled: cardNotes.setEnabled,
    refreshSendKeyLabels: cardNotes.relabel,
    appendToNote: (id, words) => {
      const addition = words.trim();
      const current = addition ? records.current(id) : null;
      if (!current || current.reply) return null;
      const box = open.get(id);
      if (box && !box.close()) return null;
      return records.append(id, addition);
    },
    mintReadyNote: (words, at) => {
      needReview();
      return records.mintReadyNote(words, at ?? defaultPage);
    },
    remove,
    unpaint: (id) => highlights?.clear(id) ?? false,
    repaint: (id, known) => {
      if (!highlights || !page) return false;
      return withPageReading(page, () => {
        const item = known ?? records.current(id);
        const element = item?.region.ref ? resolve(item.region.ref, page).element : null;
        const range = item && element ? repaintRange(element, item, page) : null;
        return !!item && !!range && !!highlights.paint(id, range, NAME.COMMENT, paintQuoteOf(item));
      });
    },
    outstanding: records.outstanding,
    boxFor: (id) => open.get(id) ?? null,
    openBoxes: boxes,
    focusedBox: focused,
    busyBoxes: () => {
      const busy: { readonly id: string }[] = boxes().filter(
        (box) => box.node && (box.holdsFocus() || box.words().trim().length > 0)
      );
      for (const id of records.unsaved()) {
        if (!busy.some((box) => box.id === id)) busy.push(open.get(id) ?? { id });
      }
      return busy;
    },
    closeAll,
    replaceOpenBoxes: () => boxes().filter((box) => box.replace()).length,
    enterPickMode,
    exitPickMode: pick.stop,
    pickMode: pick.state,
    selectionPopover: pill.report,
    selectionPopoverStyles: pill.styles
  };
}
