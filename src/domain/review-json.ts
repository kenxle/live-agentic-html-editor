/*
 * read-when: Changing what review.json says, its field classes or its bytes.
 * not-for: Where review.json is written; see src/server/store/review-writer.ts.
 */

import { isChoiceToken } from "../contract/choice.ts";
import type { ChoiceToken } from "../contract/choice.ts";
import { CLASS_DATA, CLASS_INSTRUCTION, INTENT_FIELDS } from "../contract/field-class.ts";
import type { InstructionPath } from "../contract/field-class.ts";
import { TOOL_ROUND, hasRunFields, isChoice, isItemState, isPlacement, isRunRecord } from "../contract/record.ts";
import type {
  ItemState,
  Kind,
  Placement,
  RegionRef,
  ReplyStatus,
  RunBlock,
  SlideContext,
  SourceHint
} from "../contract/record.ts";
import type { Suggestion } from "../contract/replies.ts";
import { NEW_BLOCKS_MAX_BYTES } from "../contract/run-limits.ts";
import { blockText } from "./block-text.ts";
import { decodeEntities } from "./html-syntax.ts";
import { isClosedByReviewer } from "./item-status.ts";
import { nowIso } from "./mint.ts";
import { BEFORE_MAX, CONTEXT_MAX, REPLY_TEXT_MAX, boundData, boundFiles, boundHistory } from "./review-bounds.ts";
import type { BoundHistoryEntry } from "./review-bounds.ts";
import { knownHint, pageGroups, pageSourceFor, requireReview } from "./review-pages.ts";
import type { PageSource, ReviewInput } from "./review-pages.ts";
import { runWords } from "./run-blocks.ts";
import { pageCanCarryStamp } from "./stamp-source.ts";
import { subjectHtmlOf } from "./subject.ts";
import { chronologicalThread, threadOf } from "./thread.ts";
import { listOf } from "./values.ts";
import type { Stored, StoredItem, StoredReply, StoredRound } from "./values.ts";

export { INTENT_FIELDS };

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

export const PROOFREAD_MIN_WORDS = 150;
export const FILE_NAMES: { readonly json: "review.json"; readonly events: "events.jsonl"; readonly replies: "replies.jsonl" } = {
  json: "review.json",
  events: "events.jsonl",
  replies: "replies.jsonl"
};
export const TEMP_SUFFIX = ".tmp";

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

export interface ProjectOptions {
  readonly notes?: boolean;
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

interface LocatedRef extends Stored<Pick<RegionRef, "stamp">> {
  readonly where?: unknown;
  readonly ordinal?: { readonly index?: unknown; readonly of?: unknown } | null;
  readonly text_unique?: unknown;
}

function storedRounds(item: StoredItem): readonly (StoredRound | null)[] {
  return threadOf(item);
}

export function slideContext(slide: unknown): SlideContext | null {
  if (typeof slide !== "object" || slide === null || !("total" in slide) || !("index" in slide)) return null;
  const { total, index } = slide;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return null;
  const uncounted = "uncounted" in slide && slide.uncounted === true;
  const position = typeof index === "number" && Number.isInteger(index) && index >= 1 && index <= total ? index : null;
  if (uncounted ? index !== null : position === null) return null;
  const text = (value: unknown): string | null => (typeof value === "string" ? boundData(value, CONTEXT_MAX) : null);
  return {
    index: position,
    total,
    uncounted,
    id: text("id" in slide ? slide.id : null),
    heading: text("heading" in slide ? slide.heading : null),
    text: text("text" in slide ? slide.text : null)
  };
}

export function countItems(review: Pick<ReviewInput, "items">): ItemCounts {
  const counts = { total: 0, draft: 0, ready: 0, handled: 0, not_handled: 0 };
  for (const item of review.items) {
    counts.total += 1;
    if (isItemState(item.state)) counts[item.state] += 1;
  }
  return counts;
}

function projectBlocks(list: readonly RunBlock[] | null | undefined): ProjectedBlock[] | null {
  const blocks = listOf(list);
  if (blocks.length === 0) return null;
  return blocks.map((block) => ({
    tag: block.tag,
    html: block.html,
    text: decodeEntities(blockText(typeof block.html === "string" ? block.html : "")),
    ...(block.from_anchor === true ? { from_anchor: true } : {})
  }));
}

function storedFixes(agent: StoredReply): readonly (Stored<Suggestion> | null)[] {
  return listOf(agent.suggestions);
}

function projectRound(round: StoredRound): ProjectedThreadRound {
  const reviewer: NonNullable<StoredRound["reviewer"]> = round.reviewer || {};
  const agent: StoredReply = round.agent || {};
  return {
    rev: round.rev,
    reviewer: { note: reviewer.note ?? null, change: reviewer.change ?? null, at: reviewer.at || null },
    agent: {
      status: agent.status || null,
      agent: boundData(agent.agent, CONTEXT_MAX),
      reason: boundData(agent.reason, REPLY_TEXT_MAX),
      text: boundData(agent.text, REPLY_TEXT_MAX),
      files: boundFiles(agent.files),
      at: agent.at || null,
      ...(agent.proofread === true
        ? {
            proofread: true,
            suggestions: storedFixes(agent).map((entry) => {
              const fix = entry || {};
              return {
                block: typeof fix.block === "number" ? fix.block : null,
                from: boundData(typeof fix.from === "string" ? fix.from : null, NEW_BLOCKS_MAX_BYTES),
                to: boundData(typeof fix.to === "string" ? fix.to : null, NEW_BLOCKS_MAX_BYTES)
              };
            })
          }
        : {})
    }
  };
}

function regionFacts(item: StoredItem, source: PageSource | null): ProjectedRegion {
  const ref: LocatedRef | null | undefined = item.region?.ref;
  const ordinal = ref?.ordinal;
  const hint: SourceHint | null = source?.linked ? source.hint : item.source_hint || source?.hint || null;
  return {
    stamp: ref && typeof ref.stamp === "string" && ref.stamp ? ref.stamp : null,
    where: boundData(ref?.where || null, CONTEXT_MAX),
    ordinal: {
      index: ordinal && typeof ordinal.index === "number" ? ordinal.index : 1,
      of: ordinal && typeof ordinal.of === "number" ? ordinal.of : 1
    },
    text_unique: !(ref && ref.text_unique === false),
    stamp_carriable: pageCanCarryStamp({ path: item.page_path, source_hint: hint }),
    stamp_missing:
      item.region?.check_reopen?.tool === TOOL_ROUND.PAGE_CHECK_STAMP ||
      storedRounds(item).some((round) => round?.tool === TOOL_ROUND.PAGE_CHECK_STAMP)
  };
}

function laterOf(a: unknown, b: unknown): string | null {
  const left = typeof a === "string" && a ? a : null;
  const right = typeof b === "string" && b ? b : null;
  if (left === null || right === null) return left ?? right;
  return right > left ? right : left;
}

export function projectItem(item: StoredItem, source?: PageSource | null, options?: ProjectOptions): ProjectedItem {
  const context: NonNullable<StoredItem["context"]> = item.context || {};
  const subject = context.subject;
  const slide = slideContext(context.slide);
  const run = isRunRecord(item);
  const words = run ? runWords(item.new_blocks) : null;
  const sittingMax = run ? Infinity : BEFORE_MAX;
  const reply = item.reply;
  const lost = item.state !== "handled" ? item.region?.lost : null;
  const changed = item.updated_at || item.created_at || null;
  const press: NonNullable<StoredItem["choice"]> = item.choice || {};
  return {
    id: item.id,
    rev: item.rev,
    kind: item.kind,
    state: item.state,
    reverts: item.reverts || null,
    note: item.note ?? null,
    change: item.change ?? null,
    thread: chronologicalThread(item).map(projectRound),
    quote: boundData(context.quote),
    before: boundData(item.before),
    after_full: boundData(item.after, sittingMax),
    context: {
      prefix: boundData(context.prefix, CONTEXT_MAX),
      suffix: boundData(context.suffix, CONTEXT_MAX),
      heading: boundData(context.heading, CONTEXT_MAX),
      element: boundData(context.element, CONTEXT_MAX),
      ...(slide === null ? {} : { slide })
    },
    subject: subject
      ? {
          tag: boundData(subject.tag, CONTEXT_MAX),
          src: boundData(subject.src, CONTEXT_MAX),
          alt: boundData(subject.alt, CONTEXT_MAX),
          html: boundData(subjectHtmlOf(subject)),
          near: boundData(subject.near, CONTEXT_MAX)
        }
      : null,
    before_html: boundData(item.before_html),
    after_html: boundData(item.after_html, sittingMax),
    new_blocks: projectBlocks(item.new_blocks),
    anchor_after_html: boundData(
      typeof item.anchor_after_html === "string" ? item.anchor_after_html : null,
      hasRunFields(item) ? Infinity : BEFORE_MAX
    ),
    remove_blocks: projectBlocks(item.remove_blocks),
    anchor_tag_after: typeof item.anchor_tag_after === "string" ? item.anchor_tag_after : null,
    placement: isPlacement(item.placement) ? item.placement : null,
    run_words: words,
    proofread:
      words !== null &&
      words > PROOFREAD_MIN_WORDS &&
      options?.notes !== true &&
      !storedRounds(item).some((round) => round?.agent?.proofread === true),
    region_label: boundData(item.region?.label || null, CONTEXT_MAX),
    region: regionFacts(item, source ?? null),
    after_history: boundHistory(item.after_history),
    ...(isChoice(item)
      ? {
          before: null,
          after_full: null,
          before_html: null,
          after_html: null,
          region_label: null,
          subject: null,
          region: null,
          after_history: [],
          choice: {
            group: isChoiceToken(press.group) ? press.group : null,
            answer: isChoiceToken(press.answer) ? press.answer : null
          }
        }
      : {}),
    lost: lost ? { code: lost.code || null, reason: lost.reason || null, at: lost.at || null } : null,
    reply: reply
      ? {
          status: reply.status || null,
          agent: boundData(reply.agent, CONTEXT_MAX),
          reason: boundData(reply.reason),
          text: boundData(reply.text),
          files: boundFiles(reply.files),
          at: reply.at || null,
          user_needs_to_see_reply: reply.user_needs_to_see_reply === true
        }
      : null,
    handled_not_on_page: item.handled_not_on_page === true,
    closed_by_reviewer: isClosedByReviewer(item),
    reviewer_last_changed_at: changed,
    card_first_created_at: item.created_at || null,
    waiting_since: laterOf(changed, item.received_at)
  };
}

function shownHint(hint: SourceHint | null): ProjectedPage["source_hint"] {
  const path = typeof hint === "object" ? hint?.path || null : null;
  return { known: knownHint(hint), path: boundData(path, CONTEXT_MAX) };
}

export function projectReview(review: ReviewInput): ReviewJson {
  requireReview(review);
  const notes = review.notes === true;
  return {
    schema: SCHEMA,
    generated_at: review.generated_at || nowIso(),
    review: {
      id: review.id,
      agent_session_id: review.agent_session_id || "legacy",
      started_at: review.started_at || null,
      ended_at: review.ended_at || null,
      notes
    },
    field_classes: { ...PROJECTED_FIELD_CLASS },
    intent_fields: [...INTENT_FIELDS],
    counts: countItems(review),
    pages: pageGroups(review.items, review.origin_aliases).map((group) => {
      const source = pageSourceFor(review, group);
      return {
        key: group.key,
        origin: group.origin,
        path: group.path,
        title: boundData(group.title, CONTEXT_MAX),
        source_hint: shownHint(source.hint),
        linked_file: source.linked ? (source.hint?.path ?? null) : null,
        file_origin_seen: group.file_origin_seen,
        items: group.items.map((item) => projectItem(item, source, { notes }))
      };
    })
  };
}

export function stringifyReview(projection: ReviewJson): string {
  return JSON.stringify(projection, null, 2) + "\n";
}
