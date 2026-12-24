/*
 * read-when: A key, a paste, a drop, an input method or a format does nothing in an open edit, or is not saved.
 */

import { EDIT_HOST_ATTR, isInsideOverlay } from "../../../contract/markers.ts";
import { HISTORY, historyIntentFor } from "../../../domain/gestures.ts";
import type { HistoryIntent } from "../../../domain/gestures.ts";
import { blockFor } from "../anchoring/selection.ts";
import { GROUP, on } from "../listeners.ts";
import type { ListenerHandle } from "../listeners.ts";
import { protectedBlocks, rebindTo, snapshotAfterTyping } from "../protection/protect.ts";
import { attemptEach } from "./attempt.ts";
import type { SittingReader } from "./block-reading.ts";
import { deleteSpan, mergeUnits, writeStep, writeText } from "./block-writes.ts";
import type { WriteAt } from "./block-writes.ts";
import { caretIn, caretTo, caretToEnd, liveRange, select } from "./edit-caret.ts";
import type { EditCaret } from "./edit-caret.ts";
import type { EditSession } from "./edit-session.ts";
import { makeEditable, writeFormat } from "./format-words.ts";
import { createInputTarget, plainTextOf, pointIn } from "./input-target.ts";
import { decideInput, plainPieces } from "./key-rules.ts";
import type { OpenBlocks } from "./open-blocks.ts";
import type { EditingHost, OpenEditing } from "./open-editing.ts";
import { isFocusable, isNode } from "./page-caret.ts";
import type { EditSize, RunSize } from "./size-limit.ts";
import { createStepHistory } from "./step-history.ts";
import type { StepHistory } from "./step-history.ts";
import { write } from "./write-epoch.ts";

export interface EditKind {
  readonly isRunHost: boolean;
  readonly editable: () => Element | null;
  readonly units: Pick<OpenBlocks, "unitAt" | "unitBeside">;
  readonly allows: (more: RunSize) => boolean;
  readonly clear: (range: Range) => void;
  readonly enter: (range: Range, isLine: boolean) => void;
  readonly breakAt: (range: Range, isLine: boolean) => void;
  readonly save: (isBlockChange: boolean) => void;
  readonly shortcut: (caret: Range) => boolean;
  readonly keydown: (event: KeyboardEvent) => boolean;
}
export interface OpenEdit
  extends Pick<OpenEditing, "block" | "blocks" | "holds" | "caret" | "caretNoted" | "focus" | "keydown" | "format" | "moveTo" | "rebind"> {
  readonly at: WriteAt;
  readonly history: StepHistory;
  host: () => Element;
  caretUnit: () => Element | null;
  size: () => EditSize;
  afterWrite: () => void;
  movingAnchor: <T>(change: () => T) => T;
  giveBack: () => void;
}

function onPageOnly<Ev extends Event>(handle: (event: Ev) => void): (event: Ev) => void {
  return (event) => {
    if (!isInsideOverlay(isNode(event.target) ? event.target : null)) handle(event);
  };
}

function pageBlockOf({ startContainer }: Range): Element | null {
  const element = startContainer instanceof Element ? startContainer : startContainer.parentElement;
  return blockFor(element) ?? element;
}

function bytesOf(words: string): number {
  return new TextEncoder().encode(words).length;
}

export function createOpenEdit(options: {
  readonly host: EditingHost;
  readonly session: EditSession;
  readonly blocks: OpenBlocks;
  readonly reader: SittingReader;
  readonly element: Element;
  readonly kind: EditKind;
}): OpenEdit {
  const { host, session, blocks, reader, kind } = options;
  const { view } = host;
  const { unitAt, unitBeside } = kind.units;
  const at: WriteAt = { blocks, view, anchorBefore: session.item().before };
  let editable = makeEditable(options.element, { isRunHost: kind.isRunHost });
  let handles: readonly ListenerHandle[] = [];
  let unprotected = new Set<Element>();
  let stray: { readonly block: Element; readonly html: string } | null = null;
  let kept: Range | null = null;
  let keptUnit: Element | null = null;
  let isComposing = false;
  let isFormatting = false;
  let isShiftEnter = false;

  const history = createStepHistory<EditCaret>({
    clock: host.clock,
    take: () => ({ caret: caretIn(blocks, liveRange(view)), ...reader.markup() }),
    put: (step) => {
      writeStep(at, reader.markup(), step);
    }
  });

  const holds = (node: Node | null): boolean => blocks.blockAt(node) !== null;
  const target = createInputTarget(view, blocks, kind.units);
  const caret = (): Range | null => {
    const range = liveRange(view);
    return range && holds(range.startContainer) ? range : null;
  };
  const caretUnit = (): Element | null =>
    unitAt(caret()?.startContainer ?? null) ?? (keptUnit?.isConnected ? keptUnit : null);

  const focus = (): void => {
    const back = (caret() ?? kept)?.cloneRange();
    if (isFocusable(editable.element)) editable.element.focus({ preventScroll: true });
    if (back && holds(back.startContainer)) select(view, back);
  };

  const hasLostFocus = (): boolean => {
    if (!editable.element.isConnected) return false;
    const { activeElement, body, documentElement } = view.document;
    if (activeElement === editable.element) return false;
    return activeElement === null || activeElement === body || activeElement === documentElement;
  };

  const takeFocusBack = (): void => {
    focus();
    const back = caret();
    if (back) caretTo(view, back.endContainer, back.endOffset);
    else caretToEnd(view, blocks.all().at(-1) ?? blocks.anchor());
  };

  const touchSelected = (): void => {
    const range = liveRange(view);
    const first = unitAt(range?.startContainer ?? null);
    const last = unitAt(range?.endContainer ?? null);
    if (!first || !last) {
      blocks.touchAll();
      return;
    }
    const between = first === last ? [] : blocks.unitsBetween(first, last);
    for (const unit of [first, last, ...between]) blocks.touch(unit);
  };

  const noteUnprotected = (): void => {
    for (const block of blocks.touched()) unprotected.add(block);
  };
  const protectChanges = (): void => {
    noteUnprotected();
    const changed = unprotected;
    unprotected = new Set();
    snapshotAfterTyping(editable.element, () => changed);
  };
  const size = (): EditSize => {
    noteUnprotected();
    return reader.size();
  };
  const afterWrite = (): void => {
    protectChanges();
    kind.save(true);
    host.changed();
  };

  const movingAnchor = <T>(change: () => T): T => {
    const was = blocks.anchor();
    const result = change();
    if (blocks.anchor() !== was) rebindTo(blocks.anchor());
    host.noteCaret();
    host.moved();
    return result;
  };
  const walkHistory = (step: HistoryIntent): void => {
    if (movingAnchor(step === HISTORY.UNDO ? history.undo : history.redo)) afterWrite();
  };

  const join = (side: "previous" | "next"): void => {
    const unit = unitAt(liveRange(view)?.startContainer ?? null);
    const beside = unit && unitBeside(unit, side);
    if (!beside) return;
    history.change();
    if (side === "previous") mergeUnits(at, beside, unit);
    else mergeUnits(at, unit, beside);
    afterWrite();
  };
  const typeOver = (words: string): void => {
    const range = liveRange(view);
    if (!range) return;
    history.change();
    deleteSpan(at, range);
    const left = liveRange(view);
    if (words && left) writeText(at, left, words);
    afterWrite();
  };

  const writeLines = (lines: readonly string[]): boolean =>
    lines.every((line, index) => {
      const range = liveRange(view);
      if (range && index > 0) kind.breakAt(range, true);
      if (!line) return true;
      if (!kind.allows({ blocks: 0, bytes: bytesOf(line) })) return false;
      const end = liveRange(view);
      if (end) writeText(at, end, line);
      return true;
    });
  const insertPlain = (text: string): void => {
    const range = liveRange(view);
    if (!range) return;
    history.change();
    if (!range.collapsed) kind.clear(range);
    plainPieces(text).every((lines, index) => {
      if (index > 0) {
        if (!kind.allows({ blocks: 1, bytes: 0 })) return false;
        const end = liveRange(view);
        if (end) kind.breakAt(end, false);
      }
      return writeLines(lines);
    });
    afterWrite();
  };

  const beforeInput = (event: InputEvent): void => {
    host.reveal();
    const facts = target.factsOf(event, { isComposing, isShiftEnter });
    const decision = decideInput(facts);
    const words = event.data ?? "";
    if (decision.kind === "browser") {
      const isOwnFormat = facts.inputType.startsWith("format") && !isComposing && !isFormatting;
      if (isOwnFormat && !facts.isCollapsed) history.change();
      return;
    }
    const isTyped = decision.kind === "typing" || decision.kind === "type over";
    const isFull = isTyped && words !== "" && !kind.allows({ blocks: 0, bytes: bytesOf(words) });
    if (decision.kind === "typing" && !isFull) {
      history.key();
      blocks.touch(target.startOf(event));
      return;
    }
    event.preventDefault();
    if (isFull) return;
    switch (decision.kind) {
      case "typing":
      case "refuse":
        return;
      case "history":
        walkHistory(decision.step);
        return;
      case "enter": {
        const range = liveRange(view);
        if (range) kind.enter(range, decision.isLine);
        return;
      }
      case "merge":
        join(decision.with);
        return;
      case "delete span":
        typeOver("");
        return;
      case "type over":
        typeOver(words);
        return;
      case "insert plain":
        insertPlain(plainTextOf(event.dataTransfer) || words);
    }
  };

  const input = (event: InputEvent): void => {
    host.reveal();
    if (isFormatting) return;
    touchSelected();
    if (isComposing) {
      session.keyWhileComposing(reader.read());
      return;
    }
    const range = caret();
    if (range && event.inputType === "insertText" && event.data === " " && kind.shortcut(range)) return;
    kind.save(false);
    unprotected.clear();
    host.changed();
  };

  const paste = (event: ClipboardEvent): void => {
    host.reveal();
    event.preventDefault();
    const text = plainTextOf(event.clipboardData);
    const range = liveRange(view);
    if (text && range && target.isWithin(range)) insertPlain(text);
  };
  const drop = (event: DragEvent): void => {
    event.preventDefault();
    const text = plainTextOf(event.dataTransfer);
    const point = pointIn(view.document, event);
    if (!text || !point || !holds(point.startContainer)) return;
    caretTo(view, point.startContainer, point.startOffset);
    insertPlain(text);
  };
  const cut = (event: ClipboardEvent): void => {
    const range = liveRange(view);
    if (!range || !target.isWithin(range)) event.preventDefault();
  };

  const compositionStart = (): void => {
    const range = liveRange(view);
    const block = range && !holds(range.startContainer) ? pageBlockOf(range) : null;
    if (block) {
      stray = { block, html: block.innerHTML };
      return;
    }
    history.key();
    isComposing = true;
  };
  const compositionEnd = (): void => {
    if (stray) {
      const { block, html } = stray;
      stray = null;
      write("editing.stray_composition", () => {
        block.innerHTML = html;
      });
      host.end();
      return;
    }
    isComposing = false;
    touchSelected();
    protectChanges();
    kind.save(false);
    host.changed();
  };

  const release = (): void => {
    for (const handle of handles) handle.off();
    handles = [];
  };
  const listen = (): void => {
    release();
    const { element } = editable;
    const { EDITING } = GROUP;
    handles = [
      on(element, "beforeinput", onPageOnly(beforeInput), false, EDITING),
      on(element, "input", onPageOnly(input), false, EDITING),
      on(element, "paste", onPageOnly(paste), false, EDITING),
      on(element, "drop", onPageOnly(drop), false, EDITING),
      on(element, "cut", onPageOnly(cut), false, EDITING),
      on(element, "compositionstart", onPageOnly(compositionStart), false, EDITING),
      on(element, "compositionend", onPageOnly(compositionEnd), false, EDITING)
    ];
  };
  listen();

  return {
    at,
    history,
    host: () => editable.element,
    block: blocks.anchor,
    blocks: blocks.all,
    holds,
    caret,
    caretUnit,
    caretNoted: (range) => {
      const unit = unitAt(range?.startContainer ?? null);
      if (!unit) return;
      kept = range;
      keptUnit = unit;
    },
    focus,
    size,
    afterWrite,
    movingAnchor,
    keydown: (event) => {
      isShiftEnter = event.key === "Enter" && event.shiftKey;
      if (isComposing) compositionEnd();
      if (hasLostFocus() && !event.metaKey && !event.ctrlKey) takeFocusBack();
      const { code, key, metaKey, ctrlKey, altKey, shiftKey } = event;
      const step = historyIntentFor({ code, key, metaKey, ctrlKey, altKey, shiftKey, editing: true, platform: host.platform });
      const isTab = key === "Tab" && !shiftKey && !metaKey && !ctrlKey;
      if (step) walkHistory(step);
      else if (isTab) host.toBar();
      else if (!kind.keydown(event)) return false;
      event.preventDefault();
      return true;
    },
    format: (command) => {
      const range = liveRange(view);
      if (range && !range.collapsed) history.change();
      touchSelected();
      isFormatting = true;
      try {
        return writeFormat(view, caretUnit() ?? blocks.anchor(), command);
      } finally {
        isFormatting = false;
        touchSelected();
        afterWrite();
      }
    },
    moveTo: (element) => {
      const built = protectedBlocks();
      if (!built && element === blocks.anchor()) return false;
      if (built) blocks.adopt(built.anchor, built.run);
      else blocks.adopt(blocks.isContainer ? blocks.anchor() : element, blocks.added().map((own) => own.element));
      const next = kind.editable();
      if (next && (next !== editable.element || (kind.isRunHost && !next.hasAttribute(EDIT_HOST_ATTR)))) {
        editable = makeEditable(next, { isRunHost: kind.isRunHost, movedFrom: editable });
        listen();
      }
      host.moved();
      host.changed();
      return true;
    },
    rebind: listen,
    giveBack: () => {
      attemptEach(history.endBurst, release, editable.restore);
    }
  };
}
