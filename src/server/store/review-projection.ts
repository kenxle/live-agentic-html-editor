/*
 * read-when: Changing what goes into review.json from a review's fold, such as moved sources, linked files or old addresses.
 */

import { FIELD } from "../../contract/record.ts";
import type { Item } from "../../contract/record.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { isDraft } from "../../domain/item-status.ts";
import { projectReview } from "../../domain/review-json.ts";
import type { ReviewJson } from "../../domain/review-shape.ts";
import { isLinkedPage } from "../../domain/review-pages.ts";
import type { OriginAliases } from "../../domain/review-pages.ts";
import { createFold, foldEvents, itemsOf } from "./review-fold.ts";
import type { OnDropped, ReviewFold } from "./review-fold.ts";

export interface ProjectionOptions {
  readonly generated_at?: string | undefined;
  readonly linkedFileFor?: ((pagePath: string) => string | null) | undefined;
  readonly movedPathFor?: ((file: string) => string | null) | undefined;
  readonly originAliases?: OriginAliases | undefined;
  readonly onDropped?: OnDropped | undefined;
}

function ask(lookup: (value: string) => string | null, value: string): string | null {
  try {
    return lookup(value) || null;
  } catch {
    return null;
  }
}

function hintedPath(hint: unknown): string | null {
  const hinted: unknown = hint && typeof hint === "object" && "path" in hint ? hint.path : hint;
  return typeof hinted === "string" && hinted !== "" ? hinted : null;
}

function movedHintsOf(
  items: readonly Item[],
  reviewHint: unknown,
  movedPathFor: ProjectionOptions["movedPathFor"]
): Record<string, string> | null {
  if (movedPathFor === undefined) return null;
  const moved: Record<string, string> = {};
  const seen = new Set<string>();
  for (const hint of [...items.map((item): unknown => item[FIELD.SOURCE_HINT]), reviewHint]) {
    const file = hintedPath(hint);
    if (file === null || seen.has(file)) continue;
    seen.add(file);
    const now = ask(movedPathFor, file);
    if (now !== null) moved[file] = now;
  }
  return Object.keys(moved).length > 0 ? moved : null;
}

function linkedFilesOf(items: readonly Item[], linkedFileFor: ProjectionOptions["linkedFileFor"]): Record<string, string | null> {
  const files: Record<string, string | null> = {};
  for (const item of items) {
    const pagePath = item[FIELD.PAGE_PATH];
    if (!isLinkedPage(pagePath) || Object.hasOwn(files, pagePath)) continue;
    files[pagePath] = linkedFileFor === undefined ? null : ask(linkedFileFor, pagePath);
  }
  return files;
}

export function projectFold(reviewId: string, fold: ReviewFold, options: ProjectionOptions = {}): ReviewJson {
  const items = itemsOf(fold).filter((item) => !isDraft(item));
  const hint = fold.sourcePath === null ? null : { known: true as const, path: fold.sourcePath };
  return projectReview({
    id: reviewId,
    started_at: fold.times.started_at,
    ended_at: fold.times.ended_at,
    agent_session_id: fold.times.agent_session_id,
    notes: fold.times.notes,
    generated_at: options.generated_at ?? null,
    items,
    source_hint: hint,
    moved_hints: movedHintsOf(items, hint, options.movedPathFor),
    linked_files: linkedFilesOf(items, options.linkedFileFor),
    origin_aliases: options.originAliases ?? null
  });
}

export function project(reviewId: string, events: readonly LoggedEvent[], options: ProjectionOptions = {}): ReviewJson {
  return projectFold(reviewId, foldEvents(createFold(), events, { onDropped: options.onDropped }), options);
}
