/*
 * read-when: A key, a press or a click opens the wrong block, or an edit does not hear Escape, Cmd-Enter or a click outside.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { GESTURE, gestureFor } from "../../../domain/gestures.ts";
import type { Gesture } from "../../../domain/gestures.ts";
import { blockFor } from "../anchoring/selection.ts";
import { select } from "./edit-caret.ts";
import type { EditDrawing } from "./edit-drawing.ts";
import { createGapPress } from "./gap-press.ts";
import { isInputMethodKey } from "./key-rules.ts";
import type { OpenEditing } from "./open-editing.ts";
import { isFocusable } from "./page-caret.ts";
import type { PageCaret } from "./page-caret.ts";
import { describeKey, describePointer, isCaretInBlock, isOnScrollbar, nodeOf } from "./page-events.ts";
import type { EditFacts, PageEventActions } from "./page-events.ts";

const OWN_KEYS: ReadonlySet<Gesture> = new Set([GESTURE.EDIT_BLOCK, GESTURE.ENTER_EDIT_STATE, GESTURE.COMMIT_EDIT, GESTURE.CLOSE_MENU]);

export function createEditGestures(options: {
  readonly document: Document;
  readonly window: Window;
  readonly drawing: EditDrawing;
  readonly lastCaret: PageCaret["last"];
  readonly noteCaret: PageCaret["note"];
  readonly open: () => OpenEditing | null;
  readonly isEditState: () => boolean;
  readonly railTextFocus: () => boolean;
  readonly follow: (reveal: boolean) => void;
  readonly editBlock: (block: Element) => unknown;
  readonly editAtCaret: () => void;
  readonly enterEditState: () => unknown;
  readonly writeAfter: (block: Element) => void;
  readonly finish: () => void;
}): Pick<PageEventActions, "keydown" | "pressed" | "clicked"> {
  const { document: page, window: view, drawing, lastCaret, noteCaret, open, isEditState, follow } = options;
  const { editBlock, editAtCaret, enterEditState, finish } = options;
  const isWanted = (): boolean => open() !== null || isEditState();
  const gapPress = createGapPress({ document: page, window: view, isWanted, write: options.writeAfter });

  const facts = (): EditFacts => ({
    isEditing: open() !== null,
    isEditState: isEditState(),
    isMenuOpen: drawing.bar.isMenuOpen(),
    holds: (node) => open()?.holds(node) ?? false
  });
  const isOnOwn = ({ clientX, clientY }: MouseEvent): boolean =>
    drawing.line.holds(clientX, clientY) || drawing.bar.holds(clientX, clientY);

  const chordFromRail = (event: KeyboardEvent): void => {
    const { gesture } = gestureFor(describeKey(event, facts()));
    if ((gesture !== GESTURE.EDIT_BLOCK && gesture !== GESTURE.ENTER_EDIT_STATE) || options.railTextFocus()) return;
    event.preventDefault();
    const { activeElement: active } = page;
    if (isInsideOverlay(active) && isFocusable(active)) active.blur();
    const edit = open();
    if (edit) {
      edit.focus();
      return;
    }
    const last = lastCaret();
    if (last?.startContainer.isConnected) select(view, last.cloneRange());
    if (isCaretInBlock()) editAtCaret();
    else enterEditState();
  };

  return {
    keydown: (event) => {
      if (isInputMethodKey(event)) return;
      if (isInsideOverlay(nodeOf(event))) {
        chordFromRail(event);
        return;
      }
      const edit = open();
      if (edit) noteCaret();
      follow(edit !== null && !event.metaKey && !event.ctrlKey && !event.altKey);
      if (edit?.keydown(event)) return;
      const { gesture } = gestureFor(describeKey(event, facts()));
      if (OWN_KEYS.has(gesture)) event.preventDefault();
      if (gesture === GESTURE.EDIT_BLOCK) editAtCaret();
      else if (gesture === GESTURE.ENTER_EDIT_STATE) enterEditState();
      else if (gesture === GESTURE.CLOSE_MENU) drawing.bar.closeMenu(true);
      else if (gesture === GESTURE.COMMIT_EDIT) finish();
    },
    pressed: (event) => {
      if (gapPress.pressed(event) || !isWanted() || isOnOwn(event)) return;
      if (isEditState()) {
        if (isInsideOverlay(nodeOf(event))) finish();
        return;
      }
      const isScrolling = isOnScrollbar(event, page, view);
      if (gestureFor(describePointer(event, facts(), isScrolling)).gesture === GESTURE.COMMIT_EDIT) finish();
    },
    clicked: (event) => {
      const node = nodeOf(event);
      if (gapPress.takesClick() || isInsideOverlay(node)) return;
      if (isEditState()) {
        const block = node instanceof Element ? blockFor(node) : null;
        if (block) editBlock(block);
      } else if (gestureFor(describePointer(event, facts(), false)).gesture === GESTURE.COMMIT_EDIT) finish();
    }
  };
}
