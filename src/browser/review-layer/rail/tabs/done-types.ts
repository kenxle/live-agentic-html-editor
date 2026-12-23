/*
 * read-when: The Done tab needs something more of the store, the rail or the entry file, or a caller asks something new of it.
 */

import type { Item } from "../../../../contract/record.ts";
import type { CommentListener } from "../../review/comment-records.ts";
import type { Store } from "../../storage/store.ts";
import type { TabName } from "../rail-names.ts";
import type { Rail } from "../rail-types.ts";
import type { ReopenOptions } from "./continuing.ts";
import type { UnreadByTab } from "./read-marks.ts";

export type DoneStore = Pick<
  Store,
  | "read" | "readItem" | "write" | "queueEvent" | "readSeenReplies" | "writeSeenReplies"
  | "readFollowupDraft" | "writeFollowupDraft" | "clearFollowupDraft" | "readSendKey"
>;
export type DoneRail = Pick<
  Rail,
  | "ensureStyleSheet" | "batchCards" | "upsertCard" | "getCard" | "cardNode" | "attachCardNode" | "prependCardNode"
  | "attachCardContinuation" | "detachCardNode" | "releaseCard" | "setAgentMessage" | "setCardNotice" | "clearCardBadge" | "setTabNewCount"
  | "onTabSelect" | "onCollapse" | "onCardCollapse" | "currentTab" | "isCollapsed" | "isCardCollapsed" | "setCardCollapsed"
  | "collapse" | "selectTab" | "revealCard" | "isHeld" | "nudgeRefusal" | "failures" | "showToast" | "dismissToast" | "toastInfo"
>;
export interface TabSync {
  recordItem: (item: Item, options: { readonly immediate: "ready" }) => unknown;
  markReplySeen: (item: Item) => unknown;
}
export interface DoneComments {
  readonly onChange: (listener: CommentListener) => () => void;
  readonly repaint?: (id: string) => unknown;
  readonly unpaint?: (id: string) => unknown;
}
export interface CardsComing {
  readonly isIn: (id: string) => boolean;
  readonly letIn: (ids: readonly string[]) => void;
}
export interface DoneTabOptions {
  readonly document?: Document | null;
  readonly store: DoneStore;
  readonly allStore?: Pick<Store, "readItem">;
  readonly reviewId: string;
  readonly overlay: DoneRail;
  readonly comments?: DoneComments;
  readonly sync?: () => TabSync | null | undefined;
  readonly onContinued?: (next: Item) => void;
  readonly isReadOnly?: () => boolean;
  readonly isHidden?: () => boolean;
  readonly coming?: CardsComing;
}
export interface Applied {
  readonly kind: "folded" | "refused" | "rejected" | "seen";
  readonly item: string | null;
  readonly toast: boolean;
}
export interface DoneTab {
  readonly counters: { refused: number };
  mount: () => void;
  readOpenTab: () => void;
  unmount: () => void;
  refresh: () => void;
  drawNew: (items: readonly Item[]) => void;
  applyReplies: (events: unknown) => readonly Applied[];
  reopen: (id: string, options?: ReopenOptions) => Item | null;
  followUp: (id: string, words: string) => Item | null;
  setReadOnly: () => void;
  toastWaiting: () => number;
  sweepNeglected: () => number;
  neglectDelay: (ms?: number) => number;
  followup: (id: string) => HTMLElement | null;
  focusFollowup: (id: string) => HTMLElement | null;
  thread: (id: string) => HTMLElement | null;
  question: (id: string) => HTMLElement | null;
  questionIds: () => readonly string[];
  rowCount: () => number;
  unseenIds: () => readonly string[];
  unseenByTab: () => UnreadByTab;
  markedIds: () => readonly string[];
  freshIds: () => readonly string[];
  freshTab: () => TabName | null;
  announcedIds: () => readonly string[];
  neglectedIds: () => readonly string[];
}
