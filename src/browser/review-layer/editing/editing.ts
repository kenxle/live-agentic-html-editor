/*
 * read-when: A caller needs a new editing operation, or an edit does not come back after a remount or a takeover.
 */

import { tolerateStorageQuota } from "../../../contract/failures.ts";
import { isInsideOverlay } from "../../../contract/markers.ts";
import { PLACEMENT, hasRunFields } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import type { BlockTag, FormatCommand, Platform } from "../../../domain/gestures.ts";
import { canHoldRun, isContainerAnchor } from "../anchoring/blocks.ts";
import { blockFor } from "../anchoring/selection.ts";
import { shared as listeners } from "../listeners.ts";
import { shared as pageHighlights } from "../protection/highlight.ts";
import { release } from "../protection/protect.ts";
import { schedule } from "../review/replay.ts";
import { shared as pageStore } from "../storage/store.ts";
import { attempt, attemptEach } from "./attempt.ts";
import { versionOf } from "./block-reading.ts";
import { openCellEdit } from "./cell-edit.ts";
import type { EditClock } from "./draft-clock.ts";
import type { BarState } from "./edit-bar.ts";
import type { CaretView } from "./edit-caret.ts";
import { createEditDrawing } from "./edit-drawing.ts";
import type { EditDrawing } from "./edit-drawing.ts";
import { createEditGestures } from "./edit-gestures.ts";
import { originOf } from "./edit-origin.ts";
import { isNestedShape, openedEdit, recoveredEdit } from "./edit-record.ts";
import { createEditRecords } from "./edit-records.ts";
import { emptyPageStart } from "./empty-page.ts";
import { prepareCommands } from "./format-words.ts";
import type { FormatResult } from "./format-words.ts";
import type { Editing, EditingOptions, EditingState } from "./editing-types.ts";
import { anchorBlockFor } from "./open-blocks.ts";
import type { EditingHost, OpenEditing } from "./open-editing.ts";
import { createPageCaret } from "./page-caret.ts";
import { createPageEvents } from "./page-events.ts";
import type { PageEvents } from "./page-events.ts";
import { createRecordFinder } from "./record-finder.ts";
import { openRunEdit } from "./run-edit.ts";
import { createTakeBack } from "./take-back.ts";

const NO_BLOCK: BarState = { mode: "no block", type: null, remove: "off", notice: null };
const NOTHING = { text: "", html: "" } as const;

function platformOf(view: Window | null): Platform {
  return /Mac|iPhone|iPad/.test(view?.navigator.platform ?? "") ? "mac" : "other";
}

export function createEditing(options: EditingOptions): Editing {
  const { reviewId, sync = null, railTextFocus, store = pageStore, highlights = pageHighlights } = options;
  const page = options.document === undefined ? ("document" in globalThis ? document : null) : options.document;
  const view = page?.defaultView ?? null;
  const onFailure = options.onFailure ?? null;
  const timers = view ?? globalThis;
  const clock: EditClock = {
    now: () => Date.now(),
    setTimeout: (run, ms) => timers.setTimeout(run, ms),
    clearTimeout: (timer) => {
      timers.clearTimeout(timer);
    }
  };
  let reviewed = options.page ?? null;
  let isNotes = options.notes === true;
  let isEmptyPageAsked = false;
  let isEditState = false;
  let open: OpenEditing | null = null;
  const caret = createPageCaret(view);
  let barFrame: number | null = null;

  const replaySoon = (reason: "commit" | "undo"): void => {
    queueMicrotask(() => {
      schedule(reason);
    });
  };
  const records = createEditRecords({ store, reviewId, sync, onFailure });
  const finder = createRecordFinder({ document: page, records });
  const originFor = (element: Element): ReturnType<typeof originOf> => originOf(element, page ?? element.ownerDocument, reviewed);
  const takeBack = createTakeBack({
    reviewId,
    records,
    finder,
    undone: store,
    originOf: originFor,
    leaveSession: (id) => {
      if (open?.session.id === id) dropOpen();
    },
    replay: replaySoon
  });
  const hasLostReview = (): boolean => sync?.isReadOnly?.() === true;
  const isEditOpen = (): boolean => open !== null || isEditState;

  const state = (): EditingState => {
    if (!open) return { open: false, mode: null, itemId: null, blockId: null, before: null, editState: isEditState };
    const { id, item } = open.session;
    return { open: true, itemId: id, blockId: open.block().id || null, before: item().before, editState: false, ...open.report() };
  };

  const show = (): void => {
    if (isEditOpen()) drawing?.show(open?.bar() ?? NO_BLOCK, open?.blankUnit() ?? null);
  };
  const hide = (): void => {
    if (!isEditOpen()) drawing?.hide();
  };
  const follow = (reveal: boolean): void => {
    if (isEditOpen()) drawing?.frame.changed({ reveal });
  };
  const noteCaret = (): void => {
    caret.note();
    open?.caretNoted(caret.last());
  };
  const remember = (edit: OpenEditing): void => {
    const added = edit.blocks().filter((block) => block !== edit.block() && block.parentNode !== null);
    finder.remember(edit.session.id, edit.block(), added);
  };

  const dropOpen = (): void => {
    const edit = open;
    open = null;
    if (edit) attemptEach(edit.drop, () => release(edit.block()), hide);
  };

  const end = (isLeaving: boolean): Item | null => {
    const edit = open;
    if (!edit) return null;
    open = null;
    const outcome = attempt(() => edit.leave({ isLeaving }), null);
    if (!isLeaving && (!outcome || outcome.kind === "refused")) {
      open = edit;
      attempt(show, undefined);
      return null;
    }
    attemptEach(
      () => {
        if (!outcome) edit.drop();
      },
      hide,
      () => {
        if (outcome?.kind === "unchanged" && edit.session.isNew) finder.forget(edit.session.id);
        else remember(edit);
      },
      records.retry,
      () => release(edit.block())
    );
    return outcome?.kind === "committed" ? outcome.item : null;
  };
  const endOpen = (): boolean => {
    end(false);
    return open === null;
  };

  const leaveEditState = (): void => {
    if (!isEditState) return;
    isEditState = false;
    hide();
  };
  const enterEditState = (): EditingState => {
    if (!endOpen()) return state();
    isEditState = true;
    attemptEach(show, () => drawing?.frame.show());
    return state();
  };

  const caretView: CaretView | null = view ?? (page && { document: page, getSelection: () => null });
  const host: EditingHost | null = caretView && {
    view: caretView,
    clock,
    platform: platformOf(view),
    noteCaret,
    toBar: () => drawing?.bar.focusFirst(),
    changed: () => {
      attempt(show, undefined);
    },
    reveal: () => {
      follow(true);
    },
    moved: () => {
      if (open) remember(open);
    },
    end: () => {
      end(false);
    },
    say: (words) => {
      attempt(() => drawing?.aids.say(words), undefined);
    }
  };

  const begin = (edit: OpenEditing): EditingState => {
    open = edit;
    attemptEach(() => { remember(edit); }, show, () => drawing?.frame.show(), edit.begin, show);
    return state();
  };
  const openOn = (writingIn: EditingHost, anchor: Element, isCell: boolean, found: ReturnType<typeof finder.editOn>): EditingState => {
    const { document: doc } = writingIn.view;
    highlights.ensureStylesheet();
    if ("execCommand" in doc) prepareCommands(doc);
    const placement = found?.item.placement ?? (isContainerAnchor(anchor) ? PLACEMENT.START_OF_CONTAINER : PLACEMENT.AFTER_ANCHOR);
    const isAtStart = placement === PLACEMENT.START_OF_CONTAINER;
    const item = found?.item ?? openedEdit(isAtStart ? NOTHING : versionOf(anchor), originFor(anchor));
    if (!found) records.open(item);
    const opening = { host: writingIn, records, item, isNew: !found };
    if (isCell) return begin(openCellEdit({ ...opening, block: anchor }));
    return begin(openRunEdit({ ...opening, anchor, placement, added: found?.added ?? [], refind: finder.placeOf }));
  };
  const editBlock = (block: Element | null): EditingState | null => {
    if (!block || !host || isInsideOverlay(block)) return null;
    if (open?.holds(block) || open?.block() === block) return state();
    if (!endOpen()) return null;
    leaveEditState();
    const whole = anchorBlockFor(block);
    const found = finder.editOn(block) ?? (whole === block ? null : finder.editOn(whole));
    if (found && (isNestedShape(found.item) || found.anchor.tagName === "LI")) return openOn(host, block, true, found);
    const anchor = found?.anchor ?? whole;
    const canGrow = (found && hasRunFields(found.item)) || canHoldRun<Node, Element>(anchor);
    return openOn(host, canGrow ? anchor : block, !canGrow, found);
  };
  const editAtCaret = (): void => {
    leaveEditState();
    editBlock(blockFor(null));
  };
  const writeAfter = (block: Element): void => {
    drawing?.line.pointerAway();
    if (!endOpen() || !block.isConnected) return;
    editBlock(block);
    open?.writeAfter(block);
  };

  const openEmptyPage = (): EditingState | null => {
    const container = page && isNotes && !open ? emptyPageStart(page, records.all) : null;
    return container && host && openOn(host, container, false, null);
  };
  const askEmptyPage = (): void => {
    if (!isNotes || isEmptyPageAsked || !view || !events?.isBound()) return;
    isEmptyPageAsked = true;
    clock.setTimeout(() => {
      openEmptyPage();
    }, 0);
  };

  const deleteBlock = (block?: Element | null): Item | null => {
    if (!block && open?.removeAtCaret()) return null;
    const element = block ?? open?.block() ?? null;
    if (!element) return null;
    if (open?.block() !== element) return takeBack.deleteBlock(element, finder.editOn(element)?.item ?? null);
    const [only, another] = open.blocks();
    if (only !== element || another) return null;
    open.flush();
    return takeBack.deleteBlock(element, records.current(open.session.id) ?? open.session.item());
  };
  const format = (command: FormatCommand): FormatResult | null => open?.format(command) ?? null;
  const setBlockType = (tag: BlockTag): boolean => open?.setType(tag) ?? false;

  const drawing: EditDrawing | null =
    page && view && createEditDrawing({
      document: page,
      window: view,
      highlights,
      platform: platformOf(view),
      actions: {
        format,
        setType: setBlockType,
        remove: () => {
          deleteBlock();
        },
        backToText: () => open?.focus(),
        keepCaret: noteCaret
      },
      subject: () => open && { elements: open.changed(), caret: open.caret() },
      isWanted: isEditOpen,
      write: writeAfter
    });

  const gestures =
    page && view && drawing && createEditGestures({
      document: page,
      window: view,
      drawing,
      lastCaret: caret.last,
      noteCaret,
      open: () => open,
      isEditState: () => isEditState,
      railTextFocus: railTextFocus ?? (() => false),
      follow,
      editBlock,
      editAtCaret,
      enterEditState,
      writeAfter,
      finish: () => {
        end(false);
        leaveEditState();
      }
    });

  const caretMoved = (): void => {
    noteCaret();
    follow(false);
    if (!open || !view) return;
    barFrame ??= view.requestAnimationFrame(() => {
      barFrame = null;
      show();
    });
  };
  const pointerAway = (): void => {
    drawing?.line.pointerAway();
  };

  const events: PageEvents | null =
    page && view && gestures && createPageEvents({
      document: page,
      window: view,
      listeners,
      actions: {
        ...gestures,
        keyup: (event) => open?.keyup(event),
        caretMoved,
        pointerMoved: drawing.line.pointerMoved,
        pointerAway,
        viewMoved: () => {
          follow(false);
        },
        windowLeft: () => {
          pointerAway();
          end(false);
        },
        pageLeaving: () => {
          end(true);
          sync?.sendBeforeLeaving?.();
        }
      }
    });

  return {
    onChange: (listener) =>
      records.onChange((item, event) => {
        attempt(() => {
          tolerateStorageQuota(() => {
            listener(item, event);
          }, onFailure);
        }, undefined);
      }),
    bind: (input) => {
      reviewed = input?.page ?? reviewed;
      const count = events?.bind() ?? 0;
      open?.rebind();
      records.retry();
      show();
      askEmptyPage();
      return { bound: count > 0, listeners: count };
    },
    unbind: () => events?.release(),
    teardown: () => {
      if (open && hasLostReview()) {
        open.flush();
        dropOpen();
      }
      end(true);
      events?.release();
      isEditState = false;
      drawing?.forget();
    },
    rebind: (element) => open?.moveTo(element) ?? false,
    setNotes: (notes) => {
      isNotes = notes;
      askEmptyPage();
    },
    editBlock,
    commit: () => end(false),
    deleteBlock,
    format,
    setBlockType,
    undo: takeBack.undo,
    retire: takeBack.retire,
    replyAfterUndo: (id, rev, status) => (hasLostReview() ? null : takeBack.answeredAfterUndo(id, rev, status)),
    recoverWithdrawn: () =>
      records.all().flatMap((item) => {
        const recovered = item.id === open?.session.id ? null : recoveredEdit(item);
        if (!recovered) return [];
        records.save(recovered, "committed", { immediate: "ready" });
        return [recovered];
      }),
    waiting: records.waiting,
    isEditing: () => open !== null,
    isInEditState: () => isEditState,
    enterEditState,
    openEmptyPage,
    items: () => store.read(reviewId),
    itemFor: (element) => finder.editOn(element)?.item ?? null,
    elementFor: finder.placeOf,
    state,
    sessionElements: () => open?.blocks() ?? [],
    frameRect: () => drawing?.frame.rect() ?? null,
    frameLabel: () => (drawing?.bar.report() ? drawing.bar.node.textContent : null),
    buttonNode: (name) => drawing?.bar.buttonNode(name) ?? null,
    barInfo: () => drawing?.bar.report() ?? null,
    lineInfo: () => drawing?.line.report() ?? null,
    placeholderInfo: () => drawing?.aids.placeholder() ?? null,
    announcements: () => drawing?.aids.said() ?? [],
    liveText: () => drawing?.aids.said().at(-1) ?? null
  };
}
