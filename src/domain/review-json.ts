/*
 * read-when: Changing what review.json says, its field classes or its bytes.
 * not-for: Where review.json is written; see src/server/store/review-writer.ts.
 */

import { isChoiceToken } from "../contract/choice.ts";
import { INTENT_FIELDS } from "../contract/field-class.ts";
import { TOOL_ROUND, hasRunFields, isChoice, isItemState, isPlacement, isRunRecord } from "../contract/record.ts";
import type { RegionRef, RunBlock, SlideContext, SourceHint } from "../contract/record.ts";
import type { Suggestion } from "../contract/replies.ts";
import { NEW_BLOCKS_MAX_BYTES } from "../contract/run-limits.ts";
import { blockText } from "./block-text.ts";
import { decodeEntities } from "./html-syntax.ts";
import { isClosedByReviewer } from "./item-status.ts";
import { nowIso } from "./mint.ts";
import { BEFORE_MAX, CONTEXT_MAX, REPLY_TEXT_MAX, boundData, boundFiles, boundHistory } from "./review-bounds.ts";
import { knownHint, pageGroups, pageSourceFor, requireReview } from "./review-pages.ts";
import type { PageSource, ReviewInput } from "./review-pages.ts";
import { PROJECTED_FIELD_CLASS, SCHEMA } from "./review-shape.ts";
import type { ItemCounts, ProjectedBlock, ProjectedItem, ProjectedPage, ProjectedRegion, ProjectedThreadRound, ReviewJson } from "./review-shape.ts";
import { runWords } from "./run-blocks.ts";
import { pageCanCarryStamp } from "./stamp-source.ts";
import { subjectHtmlOf } from "./subject.ts";
import { chronologicalThread, threadOf } from "./thread.ts";
import { listOf } from "./values.ts";
import type { Stored, StoredItem, StoredReply, StoredRound } from "./values.ts";

export { INTENT_FIELDS };

export const PROOFREAD_MIN_WORDS = 150;
export const FILE_NAMES: { readonly json: "review.json"; readonly events: "events.jsonl"; readonly replies: "replies.jsonl" } = {
  json: "review.json",
  events: "events.jsonl",
  replies: "replies.jsonl"
};
export const TEMP_SUFFIX = ".tmp";

export interface ProjectOptions {
  readonly notes?: boolean;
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
