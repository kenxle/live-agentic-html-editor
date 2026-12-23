/*
 * read-when: A caller of the editor passes something new, or asks it something new.
 */

import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { ReplyStatus } from "../../../contract/replies.ts";
import type { BlockTag, FormatCommand } from "../../../domain/gestures.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { BarReport, PixelRect } from "./edit-bar.ts";
import type { EditPage } from "./edit-origin.ts";
import type { EditListener, EditStore, EditSync } from "./edit-records.ts";
import type { FormatResult } from "./format-words.ts";
import type { EditReport } from "./open-editing.ts";
import type { RetireResult, UndoResult } from "./take-back.ts";
import type { WriteHereLine } from "./write-here-line.ts";
import type { WritingAids } from "./writing-aids.ts";

export interface EditingOptions {
  readonly store?: EditStore;
  readonly reviewId: string;
  readonly page?: EditPage | null;
  readonly document?: Document | null;
  readonly sync?: EditSync | null;
  readonly highlights?: Highlights;
  readonly notes?: boolean;
  readonly railTextFocus?: () => boolean;
  readonly onFailure?: (failure: Failure) => void;
}
export interface EditingState extends Partial<Omit<EditReport, "mode">> {
  readonly open: boolean;
  readonly mode: EditReport["mode"] | null;
  readonly itemId: string | null;
  readonly blockId: string | null;
  readonly before: string | null;
  readonly editState: boolean;
}
export interface Editing {
  onChange: (listener: EditListener) => () => void;
  bind: (options?: { readonly page?: EditPage }) => { readonly bound: boolean; readonly listeners: number };
  unbind: () => void;
  teardown: () => void;
  rebind: (element: Element) => boolean;
  setNotes: (notes: boolean) => void;
  editBlock: (block: Element | null) => EditingState | null;
  commit: () => Item | null;
  deleteBlock: (block?: Element | null) => Item | null;
  format: (command: FormatCommand) => FormatResult | null;
  setBlockType: (tag: BlockTag) => boolean;
  undo: (id: string) => UndoResult;
  retire: (id: string) => RetireResult;
  replyAfterUndo: (id: string, rev: unknown, status?: ReplyStatus | null) => string | null;
  recoverWithdrawn: () => readonly Item[];
  waiting: () => readonly string[];
  isEditing: () => boolean;
  isInEditState: () => boolean;
  enterEditState: () => EditingState;
  openEmptyPage: () => EditingState | null;
  items: () => readonly Item[];
  itemFor: (element: Element) => Item | null;
  elementFor: (item: Item) => Element | null;
  state: () => EditingState;
  sessionElements: () => readonly Element[];
  frameRect: () => PixelRect | null;
  frameLabel: () => string | null;
  buttonNode: (name: string) => Element | null;
  barInfo: () => BarReport | null;
  lineInfo: WriteHereLine["report"];
  placeholderInfo: WritingAids["placeholder"];
  announcements: WritingAids["said"];
  liveText: () => string | null;
}
