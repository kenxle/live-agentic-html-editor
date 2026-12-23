/*
 * read-when: A key, paste or bar button does nothing in an edit with several blocks.
 */

import { STATE, hasRunFields, isRunRecord } from "../../../contract/record.ts";
import type { Item, Placement } from "../../../contract/record.ts";
import { BLOCK_TYPES, ENTER, blockTypeChord, blockTypeLabel, markdownShortcutFor } from "../../../domain/gestures.ts";
import type { BlockTag, EnterIntent } from "../../../domain/gestures.ts";
import { recordBytes } from "../../../domain/run-record.ts";
import { firstWords } from "../../../domain/text.ts";
import { mark, snapshot } from "../protection/protect.ts";
import { attempt, attemptEach } from "./attempt.ts";
import { createSittingReader, hasWords } from "./block-reading.ts";
import { typeStateAt, writeType } from "./block-types.ts";
import type { TypeState } from "./block-types.ts";
import { addParagraphAfter, deleteAdded, deleteItem, deleteSpan, takeOutEmpty, writeEnter } from "./block-writes.ts";
import { createDraftClock } from "./draft-clock.ts";
import type { BarState } from "./edit-bar.ts";
import { caretTo, caretToEnd, isAtEnd, isAtStart, liveRange, selectFrom } from "./edit-caret.ts";
import { committedEdit, wasCommitted } from "./edit-record.ts";
import type { EditRecords } from "./edit-records.ts";
import { createEditSession } from "./edit-session.ts";
import { CEILING_FULL, CEILING_WARN, SENT, WORDS_SAID, WRITING_AT_START, writingAfter } from "./edit-words.ts";
import { enterFor, growsEdit } from "./key-rules.ts";
import { createOpenBlocks, unitsOf } from "./open-blocks.ts";
import type { NewBlock } from "./open-blocks.ts";
import { createOpenEdit } from "./open-edit.ts";
import type { EditingHost, OpenEditing } from "./open-editing.ts";
import { CEILING_WARN_RATIO, createSizeLimit } from "./size-limit.ts";
import type { RunSize } from "./size-limit.ts";

const LEAVING_KEYS = /^(Arrow|Page|Home|End)/;

function tagOf(element: Element): string {
  return element.tagName.toLowerCase();
}

export function openRunEdit(options: {
  readonly host: EditingHost;
  readonly records: EditRecords;
  readonly item: Item;
  readonly isNew: boolean;
  readonly anchor: Element;
  readonly placement: Placement;
  readonly added: readonly NewBlock[];
  readonly refind: (item: Item) => Element | null;
}): OpenEditing {
  const { host, records, item, isNew, anchor, placement, refind } = options;
  const { view } = host;
  const blocks = createOpenBlocks({ anchor, placement, added: options.added });
  const { isContainer, unitAt } = blocks;
  const anchorTag = isContainer ? tagOf(anchor) : (item.region.ref?.fingerprint?.tag?.toLowerCase() ?? tagOf(anchor));
  const reader = createSittingReader(blocks, anchorTag);
  const opened = reader.read();
  const session = createEditSession({
    item,
    isNew,
    start: {
      before: { text: item.before, html: item.before_html },
      anchorTag,
      isContainer,
      hadRunFields: hasRunFields(item),
      hasUnseenRun: isRunRecord(item) && blocks.added().length === 0
    },
    opened,
    records
  });

  const measure = (): number => {
    const now = session.item();
    return recordBytes(committedEdit(now, reader.read(), "run", wasCommitted(now)) ?? now);
  };
  const draft = createDraftClock(host.clock, () => {
    session.key(reader.read());
  });
  let limit = createSizeLimit(measure);
  let wasRefused = false;

  const save = (isBlockChange: boolean): void => {
    const size = edit.size();
    limit.note(size);
    if (isBlockChange && limit.ratio() >= CEILING_WARN_RATIO) {
      limit = createSizeLimit(measure);
      limit.note(size);
    }
    draft.key(size.bytes, isBlockChange || session.item().state === STATE.READY);
  };
  const allows = (more: RunSize): boolean => {
    if (blocks.touched().size > 0) limit.note(edit.size());
    if (limit.allows(more)) return true;
    wasRefused = true;
    host.changed();
    return false;
  };

  const enterIntent = (range: Range, isLine: boolean): EnterIntent | null => {
    const unit = unitAt(range.startContainer);
    if (!unit) return null;
    const intent = enterFor({
      isLine,
      tag: tagOf(unit),
      atStart: isAtStart(range, unit),
      atEnd: isAtEnd(range, unit),
      isEmpty: !hasWords(unit),
      isLastItem: !unit.nextElementSibling
    });
    return intent && growsEdit(intent) && !allows({ blocks: 1, bytes: 0 }) ? null : intent;
  };
  const enter = (pressedAt: Range, isLine: boolean): void => {
    const spans = unitAt(pressedAt.startContainer) !== unitAt(pressedAt.endContainer);
    if (spans) {
      edit.history.change();
      deleteSpan(edit.at, pressedAt);
    }
    const range = spans ? liveRange(view) : pressedAt;
    const intent = range && enterIntent(range, isLine);
    if (intent) {
      if (!spans) edit.history.change();
      writeEnter(edit.at, range, intent);
    }
    if (intent || spans) edit.afterWrite();
  };
  const clear = (range: Range): void => {
    deleteSpan(edit.at, range);
  };
  const breakAt = (range: Range, isLine: boolean): void => {
    const unit = unitAt(range.startContainer);
    if (!unit) return;
    const split = isAtEnd(range, unit) ? ENTER.SIBLING : ENTER.SPLIT;
    writeEnter(edit.at, range, isLine ? ENTER.LINE : tagOf(unit) === "li" ? ENTER.NEW_ITEM : split);
  };

  const typeState = (): TypeState => typeStateAt(edit.at, edit.caretUnit());
  const writeBlockType = (unit: Element, tag: BlockTag): void => {
    edit.movingAnchor(() => {
      writeType(edit.at, unit, tag);
    });
    edit.afterWrite();
    host.say(blockTypeLabel(tag) ?? "");
  };
  const setType = (tag: BlockTag): boolean => {
    const unit = edit.caretUnit();
    const state = typeState();
    if (!unit || !state.allowed.has(tag) || state.tag === tag) return false;
    edit.history.change();
    writeBlockType(unit, tag);
    return true;
  };
  const shortcut = (caret: Range): boolean => {
    const unit = caret.collapsed ? unitAt(caret.startContainer) : null;
    if (!unit || tagOf(unit) === "li") return false;
    const head = view.document.createRange();
    head.setStart(unit, 0);
    head.setEnd(caret.startContainer, caret.startOffset);
    const tag = markdownShortcutFor(head.toString());
    const state = typeState();
    if (!tag || !state.allowed.has(tag)) return false;
    edit.history.change();
    deleteSpan(edit.at, head);
    caretTo(view, unit.firstChild instanceof Text ? unit.firstChild : unit, 0);
    if (state.tag === tag) edit.afterWrite();
    else writeBlockType(unit, tag);
    return true;
  };

  const selectAll = (): void => {
    const units = blocks.all().flatMap(unitsOf);
    const [first] = units;
    const last = units.at(-1);
    if (first && last) selectFrom(view, first, last);
  };
  const keydown = (event: KeyboardEvent): boolean => {
    const { code, key, metaKey, ctrlKey, altKey, shiftKey } = event;
    const altGraph = event.getModifierState("AltGraph");
    const tag = blockTypeChord({ code, key, metaKey, ctrlKey, altKey, shiftKey, altGraph, platform: host.platform });
    if (tag) setType(tag);
    const isAll = (metaKey || ctrlKey) && !shiftKey && !altKey && (code === "KeyA" || key.toLowerCase() === "a");
    if (isAll) selectAll();
    return tag !== null || isAll;
  };

  const edit = createOpenEdit({
    host,
    session,
    blocks,
    reader,
    element: blocks.host() ?? anchor,
    kind: { isRunHost: true, editable: blocks.host, units: blocks, allows, clear, enter, breakAt, save, shortcut, keydown }
  });
  attempt(() => {
    mark(anchor, {
      reason: "edit",
      item: item.id,
      blocks: blocks.all,
      host: edit.host,
      refind: () => refind(session.item()),
      container: isContainer,
      placement
    });
  }, undefined);
  limit.note(edit.size());

  const bar = (): BarState => {
    const ratio = limit.ratio();
    const full = wasRefused || ratio >= 1 ? CEILING_FULL : null;
    const start = edit.caret()?.startContainer ?? null;
    const isInAnchor = blocks.blockAt(start) === blocks.anchor();
    const isHolding = isInAnchor && blocks.added().length > 0;
    return {
      mode: "run",
      type: typeState(),
      remove: blocks.itemToDelete(start) ? "item" : isHolding ? "off" : "block",
      notice: full ?? (ratio >= CEILING_WARN_RATIO ? CEILING_WARN : null)
    };
  };

  return {
    ...edit,
    session,
    begin: () => {
      const hadCaret = edit.caret() !== null;
      edit.focus();
      if (!hadCaret && !isContainer) caretToEnd(view, anchor);
      snapshot();
      host.say(isContainer ? WRITING_AT_START : writingAfter(firstWords(anchor.textContent, WORDS_SAID)));
      if (!isContainer || blocks.added().length > 0) return;
      addParagraphAfter(edit.at, anchor);
      edit.afterWrite();
    },
    changed: () => {
      const { anchor: now, anchorTagAfter } = reader.read();
      const isTyped = anchorTagAfter !== null || now.html !== opened.anchor.html;
      const isHeld = blocks.blockAt(edit.caret()?.startContainer ?? null) === blocks.anchor();
      const added = blocks.added().map(({ element }) => element);
      if (isContainer) return added.length > 0 ? added : [blocks.anchor()];
      return added.length === 0 || isHeld || isTyped ? [blocks.anchor(), ...added] : added;
    },
    keyup: ({ key }) => {
      if (!LEAVING_KEYS.test(key) || !liveRange(view)) return;
      if (blocks.blockAt(view.getSelection()?.focusNode ?? null)) host.changed();
      else host.end();
    },
    setType,
    removeAtCaret: () => {
      const unit = edit.caretUnit();
      const item = blocks.itemToDelete(edit.caret()?.startContainer ?? unit);
      const block = blocks.blockAt(unit);
      if (!item && (!block || block === blocks.anchor())) return false;
      edit.history.change();
      if (item) deleteItem(edit.at, item);
      else if (block) deleteAdded(edit.at, block);
      host.noteCaret();
      edit.afterWrite();
      return true;
    },
    writeAfter: (block) => {
      edit.history.change();
      addParagraphAfter(edit.at, blocks.blockAt(block) ?? blocks.anchor());
      edit.afterWrite();
    },
    bar,
    blankUnit: () => {
      const unit = unitAt(edit.caret()?.startContainer ?? null);
      return unit && blocks.blockAt(unit) !== blocks.anchor() && !hasWords(unit) ? unit : null;
    },
    flush: draft.flush,
    leave: ({ isLeaving }) => {
      draft.cancel();
      const outcome = session.commit(reader.read(), { isLeaving });
      if (outcome.kind === "refused" && !isLeaving) return outcome;
      edit.giveBack();
      attemptEach(() => {
        takeOutEmpty(blocks);
      });
      if (outcome.kind === "committed") host.say(SENT);
      return outcome;
    },
    drop: () => {
      draft.cancel();
      edit.giveBack();
    },
    report: () => {
      const { label, allowed } = typeState();
      const { undo, redo, chars } = edit.history.report();
      return {
        mode: "run",
        anchorTag: isContainer ? null : tagOf(blocks.anchor()),
        placement,
        runTags: blocks.added().map(({ element }) => tagOf(element)),
        menuLabel: label,
        menuDisabled: allowed.size === 0,
        enabledTypes: Object.fromEntries(BLOCK_TYPES.map(({ tag }) => [tag, allowed.has(tag)])),
        ceilingRatio: limit.ratio(),
        historyDepth: undo,
        redoDepth: redo,
        historyChars: chars
      };
    }
  };
}
