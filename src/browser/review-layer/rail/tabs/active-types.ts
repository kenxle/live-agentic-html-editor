/*
 * read-when: The Active tab needs something more of the comments, the store or the rail.
 */

import type { Item } from "../../../../contract/record.ts";
import type { CommentListener } from "../../review/comment-records.ts";
import type { Store } from "../../storage/store.ts";
import type { Rail } from "../rail-types.ts";
import type { MakeElement } from "../turn.ts";

export interface NoteHandle {
  readonly id: string;
  readonly input: HTMLElement | null;
  focus: () => HTMLElement | null;
}
export interface TabComments {
  outstanding: () => readonly Item[];
  onChange: (listener: CommentListener) => () => void;
  openNote: (options: { readonly host: HTMLElement; readonly focus: false }) => NoteHandle;
  boxFor: (id: string) => { commit: () => Item | null } | null;
  editInPlace: (id: string, note: HTMLElement) => { commit: () => Item | null } | null;
  attachNoteEditor: (id: string, note: HTMLElement) => unknown;
  detachNoteEditor: (id: string) => boolean;
  setNoteEditorEnabled: (id: string, enabled: boolean) => unknown;
  appendToNote: (id: string, words: string) => Item | null;
  remove: (id: string) => boolean;
}
export type DraftStore = Pick<Store, "readSendKey" | "readFollowupDraft" | "writeFollowupDraft" | "clearFollowupDraft">;
export type ActiveRail = Pick<
  Rail,
  | "ensureStyleSheet" | "batchCards" | "upsertCard" | "attachCardNode" | "detachCardNode" | "releaseCard"
  | "cardNode" | "isHeld" | "nudgeRefusal" | "failures"
>;
export interface RowPort {
  readonly make: MakeElement;
  readonly comments: TabComments;
  readonly store: DraftStore;
  readonly rail: ActiveRail;
  readonly reviewId: string;
  readonly isReadOnly: () => boolean;
  readonly page: Document;
}
