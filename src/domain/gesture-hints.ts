/*
 * read-when: Changing a hint line, or what the hotkey panel says about a shortcut.
 */

import { GESTURE } from "./gestures.ts";
import type { Gesture } from "./gestures.ts";
import { normalizeSendKey, SEND_KEY_WORDS } from "./send-key.ts";
import type { SendKey } from "./send-key.ts";

export interface HintRow {
  readonly gesture: Gesture;
  readonly keys: string;
  readonly when: string;
  readonly hint: string;
  readonly panelKeys?: string;
  readonly panelHint?: string;
  readonly inPanel?: false;
}

export interface HintLine {
  readonly keys: string;
  readonly hint: string;
}

export const TABLE: readonly HintRow[] = [
  {
    gesture: GESTURE.COMMENT_ON_SELECTION,
    keys: "Cmd-Shift-C",
    when: "text selected",
    hint: "Select text and press Cmd-Shift-C to comment on it."
  },
  {
    gesture: GESTURE.ENTER_ELEMENT_PICK,
    keys: "Cmd-Shift-C",
    when: "nothing selected",
    hint: "Press Cmd-Shift-C with nothing selected, then click any element to comment on the whole thing.",
    panelKeys: "Cmd-Shift-C (no selection)",
    panelHint:
      "As you hover over elements, they will be outlined. Click an element to comment on the element. Useful for images and other hard to highlight elements."
  },
  {
    gesture: GESTURE.PICK_ELEMENT,
    keys: "click",
    when: "element-pick mode is open",
    hint: "Click the outlined element to comment on it. Esc cancels.",
    inPanel: false
  },
  {
    gesture: GESTURE.EDIT_BLOCK,
    keys: "Cmd-Shift-E",
    when: "the cursor or a selection is in a block",
    hint: "Press Cmd-Shift-E to edit the block you are in. Just that block.",
    panelHint: "Select text and press Cmd-Shift-E to edit it by hand."
  },
  {
    gesture: GESTURE.ENTER_EDIT_STATE,
    keys: "Cmd-Shift-E",
    when: "the cursor is in no block",
    hint: "Click + Write here to add text. Esc to finish.",
    panelKeys: "Cmd-Shift-E (no selection)",
    panelHint: "As you hover, editable areas will be outlined. Click an area to hand edit it. Esc to finish."
  },
  {
    gesture: GESTURE.MARK_READY,
    keys: SEND_KEY_WORDS.enter.keys,
    when: "a comment box is focused",
    hint: SEND_KEY_WORDS.enter.hint,
    panelHint: SEND_KEY_WORDS.enter.panelHint
  },
  {
    gesture: GESTURE.COMMIT_EDIT,
    keys: "Cmd-Enter, Esc, or a click outside",
    when: "a block is in edit state",
    hint: "Cmd-Enter, Esc, or click outside to finish the edit and give the page back.",
    panelKeys: "Cmd-Enter or Esc",
    panelHint: "Finish your edit."
  },
  {
    gesture: GESTURE.CANCEL,
    keys: "Esc",
    when: "element-pick mode is open, or a comment box is focused",
    hint: "Esc closes the comment box or cancels picking. Your draft is kept.",
    panelHint: "Esc closes the comment box or cancels picking. Half-written drafts are kept in the chat bar."
  },
  {
    gesture: GESTURE.TOGGLE_PRESENT,
    keys: "Cmd-Shift-X",
    when: "always, including while the tool is hidden",
    hint: "Press Cmd-Shift-X to hide the review while you present, and again to bring it back.",
    panelHint: "Presentation mode. Toggle hiding the chat bar and the pill."
  },
  {
    gesture: GESTURE.TOGGLE_RAIL,
    keys: "Cmd-Shift-1",
    when: "always, except while the review is hidden for presenting",
    hint: "Press Cmd-Shift-1 to open or close the review panel.",
    panelHint: "Toggle the chat bar."
  },
  {
    gesture: GESTURE.PAGE_DEFAULT,
    keys: "everything else",
    when: "always",
    hint: "Everything else is the page. Links, buttons, and forms work exactly as they do without this.",
    panelKeys: "page hotkeys",
    panelHint: "Other page hotkeys should work as normal."
  }
];

function rowFor(row: HintRow, sendKey: SendKey | undefined): HintRow {
  if (row.gesture !== GESTURE.MARK_READY) return row;
  const words = SEND_KEY_WORDS[normalizeSendKey(sendKey)];
  return { ...row, keys: words.keys, hint: words.hint, panelHint: words.panelHint };
}

export function hintFor(gesture: Gesture, sendKey?: SendKey): string | null {
  const row = TABLE.find((one) => one.gesture === gesture);
  return row === undefined ? null : rowFor(row, sendKey).hint;
}

export function hintLines(sendKey?: SendKey): readonly HintLine[] {
  return TABLE.map((row) => {
    const got = rowFor(row, sendKey);
    return { keys: got.keys, hint: got.hint };
  });
}

export function panelLines(sendKey?: SendKey): readonly HintLine[] {
  return TABLE.filter((row) => row.inPanel !== false).map((row) => {
    const got = rowFor(row, sendKey);
    return { keys: got.panelKeys ?? got.keys, hint: got.panelHint ?? got.hint };
  });
}
