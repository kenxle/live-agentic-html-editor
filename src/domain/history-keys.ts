/*
 * read-when: Changing which key or menu command is undo or redo while writing on the page.
 */

import type { Platform } from "./gestures.ts";
import { isKey, isPrimaryModifier } from "./send-key.ts";
import type { Modifiers } from "./send-key.ts";

export const HISTORY = { UNDO: "undo", REDO: "redo" } as const;
export type HistoryIntent = (typeof HISTORY)[keyof typeof HISTORY];

export interface HistoryInput extends Modifiers {
  readonly code?: string;
  readonly key?: string;
  readonly inputType?: string;
  readonly editing?: boolean;
  readonly platform?: Platform;
}

export function historyIntentFor(input: HistoryInput): HistoryIntent | null {
  if (input.editing !== true) return null;
  if (input.inputType === "historyUndo") return HISTORY.UNDO;
  if (input.inputType === "historyRedo") return HISTORY.REDO;
  if (!isPrimaryModifier(input) || input.altKey === true) return null;
  if (input.code === "KeyZ" || isKey(input.key, "z")) return input.shiftKey === true ? HISTORY.REDO : HISTORY.UNDO;
  if (input.platform !== "mac" && input.ctrlKey === true && (input.code === "KeyY" || isKey(input.key, "y"))) {
    return HISTORY.REDO;
  }
  return null;
}
