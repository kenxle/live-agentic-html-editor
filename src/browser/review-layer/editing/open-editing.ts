/*
 * read-when: The editor needs to ask an open edit something new, or an open edit needs something from the editor.
 */

import type { Placement } from "../../../contract/record.ts";
import type { BlockTag, FormatCommand, Platform } from "../../../domain/gestures.ts";
import type { EditClock } from "./draft-clock.ts";
import type { BarState } from "./edit-bar.ts";
import type { CaretView } from "./edit-caret.ts";
import type { CommitOutcome, EditSession } from "./edit-session.ts";
import type { FormatResult } from "./format-words.ts";

export interface EditReport {
  readonly mode: "run" | "legacy";
  readonly anchorTag?: string | null;
  readonly placement?: Placement;
  readonly runTags?: readonly string[];
  readonly menuLabel?: string;
  readonly menuDisabled?: boolean;
  readonly enabledTypes?: Readonly<Record<string, boolean>>;
  readonly ceilingRatio?: number;
  readonly historyDepth?: number;
  readonly redoDepth?: number;
  readonly historyChars?: number;
}
export interface OpenEditing {
  readonly session: EditSession;
  begin: () => void;
  block: () => Element;
  blocks: () => readonly Element[];
  holds: (node: Node | null) => boolean;
  changed: () => readonly Element[];
  caret: () => Range | null;
  caretNoted: (range: Range | null) => void;
  focus: () => void;
  keydown: (event: KeyboardEvent) => boolean;
  keyup: (event: KeyboardEvent) => void;
  format: (command: FormatCommand) => FormatResult;
  setType: (tag: BlockTag) => boolean;
  removeAtCaret: () => boolean;
  writeAfter: (block: Element) => void;
  moveTo: (element: Element) => boolean;
  rebind: () => void;
  bar: () => BarState;
  blankUnit: () => Element | null;
  flush: () => void;
  leave: (options: { readonly isLeaving: boolean }) => CommitOutcome;
  drop: () => void;
  report: () => EditReport;
}
export interface EditingHost {
  readonly view: CaretView;
  readonly clock: EditClock;
  readonly platform: Platform;
  readonly noteCaret: () => void;
  readonly toBar: () => void;
  readonly changed: () => void;
  readonly reveal: () => void;
  readonly moved: () => void;
  readonly end: () => void;
  readonly say: (words: string) => void;
}
