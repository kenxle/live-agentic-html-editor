/*
 * read-when: Adding a field to review.json, or changing whether an agent reads a field as an instruction or as data.
 */

import type { ChoiceToken } from "../contract/choice.ts";
import { CLASS_DATA, CLASS_INSTRUCTION } from "../contract/field-class.ts";
import type { InstructionPath } from "../contract/field-class.ts";
import type { ItemState, Kind, Placement, SlideContext } from "../contract/record.ts";
import type { ReplyStatus } from "../contract/replies.ts";
import type { BoundHistoryEntry } from "./review-bounds.ts";

export const SCHEMA = "lahe.review/5";

export const PROJECTED = {
  NOTE: "note",
  CHANGE: "change",
  QUOTE: "quote",
  BEFORE: "before",
  AFTER_FULL: "after_full",
  CONTEXT: "context",
  BEFORE_HTML: "before_html",
  AFTER_HTML: "after_html",
  REGION_LABEL: "region_label",
  REGION: "region",
  SUBJECT: "subject",
  AFTER_HISTORY: "after_history",
  THREAD: "thread",
  NEW_BLOCKS: "new_blocks",
  ANCHOR_AFTER_HTML: "anchor_after_html",
  REMOVE_BLOCKS: "remove_blocks",
  ANCHOR_TAG_AFTER: "anchor_tag_after",
  PLACEMENT: "placement",
  RUN_WORDS: "run_words",
  PROOFREAD: "proofread",
  CHOICE: "choice"
} as const;

export type DataField =
  | "quote"
  | "before"
  | "after_full"
  | "context"
  | "before_html"
  | "after_html"
  | "region_label"
  | "region"
  | "subject"
  | "after_history"
  | "new_blocks"
  | "anchor_after_html"
  | "remove_blocks";

export const DATA_FIELDS: readonly DataField[] = [
  "quote",
  "before",
  "after_full",
  "context",
  "before_html",
  "after_html",
  "region_label",
  "region",
  "subject",
  "after_history",
  "new_blocks",
  "anchor_after_html",
  "remove_blocks"
];

export interface ProjectedSuggestion {
  readonly block: number | null;
  readonly from: string | null;
  readonly to: string | null;
}

export interface ProjectedThreadAgent {
  readonly status: ReplyStatus | null;
  readonly agent: string | null;
  readonly reason: string | null;
  readonly text: string | null;
  readonly files: readonly string[];
  readonly at: string | null;
  readonly proofread?: true;
  readonly suggestions?: readonly ProjectedSuggestion[];
}

export interface ProjectedThreadRound {
  readonly rev: number;
  readonly reviewer: { readonly note: string | null; readonly change: string | null; readonly at: string | null };
  readonly agent: ProjectedThreadAgent;
}

export interface ProjectedReply {
  readonly status: ReplyStatus | null;
  readonly agent: string | null;
  readonly reason: string | null;
  readonly text: string | null;
  readonly files: readonly string[];
  readonly at: string | null;
  readonly user_needs_to_see_reply: boolean;
}

export interface ProjectedLost {
  readonly code: string | null;
  readonly reason: string | null;
  readonly at: string | null;
}

export interface ProjectedSubject {
  readonly tag: string | null;
  readonly src: string | null;
  readonly alt: string | null;
  readonly html: string | null;
  readonly near: string | null;
}

export interface ProjectedRegion {
  readonly stamp: string | null;
  readonly where: string | null;
  readonly ordinal: { readonly index: number; readonly of: number };
  readonly text_unique: boolean;
  readonly stamp_carriable: boolean;
  readonly stamp_missing: boolean;
}

export interface ProjectedBlock {
  readonly tag: string;
  readonly html: string;
  readonly text: string;
  readonly from_anchor?: true;
}

export interface ProjectedContext {
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly heading: string | null;
  readonly element: string | null;
  readonly slide?: SlideContext;
}

export interface ProjectedItem {
  readonly id: string;
  readonly rev: number;
  readonly kind: Kind;
  readonly state: ItemState;
  readonly reverts: string | null;
  readonly note: string | null;
  readonly change: string | null;
  readonly thread: readonly ProjectedThreadRound[];
  readonly quote: string | null;
  readonly before: string | null;
  readonly after_full: string | null;
  readonly context: ProjectedContext;
  readonly subject: ProjectedSubject | null;
  readonly before_html: string | null;
  readonly after_html: string | null;
  readonly new_blocks: readonly ProjectedBlock[] | null;
  readonly anchor_after_html: string | null;
  readonly remove_blocks: readonly ProjectedBlock[] | null;
  readonly anchor_tag_after: string | null;
  readonly placement: Placement | null;
  readonly run_words: number | null;
  readonly proofread: boolean;
  readonly region_label: string | null;
  readonly region: ProjectedRegion | null;
  readonly after_history: readonly BoundHistoryEntry[];
  readonly choice?: { readonly group: ChoiceToken | null; readonly answer: ChoiceToken | null };
  readonly lost: ProjectedLost | null;
  readonly reply: ProjectedReply | null;
  readonly handled_not_on_page: boolean;
  readonly closed_by_reviewer: boolean;
  readonly reviewer_last_changed_at: string | null;
  readonly card_first_created_at: string | null;
  readonly waiting_since: string | null;
}

type UnclassedItemKey =
  | "id"
  | "rev"
  | "kind"
  | "state"
  | "reverts"
  | "thread"
  | "choice"
  | "lost"
  | "reply"
  | "reviewer_last_changed_at"
  | "card_first_created_at"
  | "waiting_since";

export type ProjectedPath =
  | InstructionPath
  | Exclude<keyof ProjectedItem, UnclassedItemKey>
  | "title"
  | "origin"
  | "path"
  | `reply.${Exclude<keyof ProjectedReply, "status" | "files">}`
  | "thread[].rev"
  | `thread[].reviewer.${keyof ProjectedThreadRound["reviewer"]}`
  | `thread[].agent.${keyof ProjectedThreadAgent}`
  | `catalog_requests[].${"title" | "path" | "candidate" | "folder" | "handoff"}`;

export const PROJECTED_FIELD_CLASS: {
  readonly [Path in ProjectedPath]: Path extends InstructionPath ? typeof CLASS_INSTRUCTION : typeof CLASS_DATA;
} = {
  note: CLASS_INSTRUCTION,
  change: CLASS_INSTRUCTION,
  "choice.group": CLASS_INSTRUCTION,
  "choice.answer": CLASS_INSTRUCTION,
  quote: CLASS_DATA,
  before: CLASS_DATA,
  after_full: CLASS_DATA,
  context: CLASS_DATA,
  before_html: CLASS_DATA,
  after_html: CLASS_DATA,
  region_label: CLASS_DATA,
  region: CLASS_DATA,
  subject: CLASS_DATA,
  after_history: CLASS_DATA,
  new_blocks: CLASS_DATA,
  anchor_after_html: CLASS_DATA,
  remove_blocks: CLASS_DATA,
  anchor_tag_after: CLASS_DATA,
  placement: CLASS_DATA,
  run_words: CLASS_DATA,
  proofread: CLASS_DATA,
  title: CLASS_DATA,
  origin: CLASS_DATA,
  path: CLASS_DATA,
  "reply.agent": CLASS_DATA,
  "reply.reason": CLASS_DATA,
  "reply.text": CLASS_DATA,
  "reply.at": CLASS_DATA,
  "reply.user_needs_to_see_reply": CLASS_DATA,
  handled_not_on_page: CLASS_DATA,
  closed_by_reviewer: CLASS_DATA,
  "thread[].rev": CLASS_DATA,
  "thread[].reviewer.note": CLASS_DATA,
  "thread[].reviewer.change": CLASS_DATA,
  "thread[].reviewer.at": CLASS_DATA,
  "thread[].agent.status": CLASS_DATA,
  "thread[].agent.agent": CLASS_DATA,
  "thread[].agent.reason": CLASS_DATA,
  "thread[].agent.text": CLASS_DATA,
  "thread[].agent.files": CLASS_DATA,
  "thread[].agent.at": CLASS_DATA,
  "catalog_requests[].title": CLASS_DATA,
  "catalog_requests[].path": CLASS_DATA,
  "catalog_requests[].candidate": CLASS_DATA,
  "catalog_requests[].folder": CLASS_DATA,
  "catalog_requests[].handoff": CLASS_DATA,
  "thread[].agent.proofread": CLASS_DATA,
  "thread[].agent.suggestions": CLASS_DATA
};

export interface ItemCounts {
  readonly total: number;
  readonly draft: number;
  readonly ready: number;
  readonly handled: number;
  readonly not_handled: number;
}

export interface ProjectedPage {
  readonly key: string;
  readonly origin: string;
  readonly path: string;
  readonly title: string | null;
  readonly source_hint: { readonly known: boolean; readonly path: string | null };
  readonly linked_file: string | null;
  readonly file_origin_seen: boolean;
  readonly items: readonly ProjectedItem[];
}

export interface ReviewJson {
  readonly schema: typeof SCHEMA;
  readonly generated_at: string;
  readonly review: {
    readonly id: string;
    readonly agent_session_id: string;
    readonly started_at: string | null;
    readonly ended_at: string | null;
    readonly notes: boolean;
  };
  readonly field_classes: typeof PROJECTED_FIELD_CLASS;
  readonly intent_fields: readonly string[];
  readonly counts: ItemCounts;
  readonly pages: readonly ProjectedPage[];
}
