/*
 * read-when: A page carries the wrong review or none, or changing which review answers on a file.
 */

import path from "node:path";
import type { Item } from "../../contract/record.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { isDraft } from "../../domain/item-status.ts";
import { createEventLog } from "../store/event-log.ts";
import { realOrNull, likely } from "../store/real-paths.ts";
import { read } from "../store/review-files.ts";
import type { HeldReview, ReviewMeta } from "../store/review-files.ts";
import { itemsFrom } from "../store/review-fold.ts";
import { recordedThroughMove, recordsACopyOn, underATwin } from "./gone-worktree.ts";
import { isWithin } from "./home-boundary.ts";
import { pairsInto } from "./moved-page.ts";
import { fileOfItem } from "./page-files.ts";
import { mayServeFrom, namesFile, placesOf, recordsFile, servedRootsOf, servesFrom } from "./recorded-files.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import { registryFor } from "./site-registry.ts";
import type { MoveRegistry, Registry } from "./site-registry.ts";

export interface PageAsked {
  readonly paths: readonly string[];
  readonly real: string | null;
  readonly mounted: boolean;
}

export interface PageReview {
  readonly review: SafeId;
  readonly token: string;
  readonly notes: boolean;
  readonly meta: ReviewMeta;
}

export interface Holder {
  readonly review: string;
  readonly meta: ReviewMeta;
  readonly tier: 1 | 2 | 3;
  readonly moved?: boolean;
  readonly ruled?: boolean;
}

export type AnsweringReview = RecordedPaths &
  Pick<ReviewMeta, "retired_at" | "only_recorded_pages"> & { readonly id: string };

interface Candidate {
  readonly review: string;
  readonly at: string;
  readonly meta: ReviewMeta;
}

interface Winner<Of> {
  readonly one: Of;
  readonly ruled: boolean;
}

function isRetired(meta: Pick<ReviewMeta, "retired_at">): boolean {
  return typeof meta.retired_at === "string";
}

function stampOf(meta: ReviewMeta): string {
  const created = typeof meta.created_at === "string" ? meta.created_at : "";
  const served = typeof meta.served_at === "string" ? meta.served_at : "";
  return served > created ? served : created;
}

function candidateFor(held: HeldReview): Candidate {
  return { review: held.id, at: stampOf(held.meta), meta: held.meta };
}

function newer(candidate: Candidate, best: Candidate | null): boolean {
  if (best === null) return true;
  return candidate.at !== best.at ? candidate.at > best.at : candidate.review > best.review;
}

function newestOf<Of extends Candidate>(list: readonly Of[]): Of | null {
  let best: Of | null = null;
  for (const one of list) if (newer(one, best)) best = one;
  return best;
}

export function committedRecords(dir: string, registry: Registry, reviewId: string): readonly Item[] {
  let items: readonly Item[] | null = null;
  try {
    items = registry.items?.(reviewId) ?? null;
  } catch {
    items = null;
  }
  if (items === null) {
    try {
      items = itemsFrom(createEventLog({ dir }).read(reviewId));
    } catch {
      items = [];
    }
  }
  return items.filter((item) => !isDraft(item));
}

function holdsRecordOn(dir: string, registry: Registry, meta: ReviewMeta, file: string): boolean {
  return committedRecords(dir, registry, meta.id).some((item) => fileOfItem(dir, registry, meta, item) === file);
}

function tierOneWinner(
  dir: string,
  registry: Registry,
  file: string | null,
  list: readonly Candidate[],
  moved: ReadonlySet<string>
): Winner<Candidate> | null {
  const top = newestOf(list);
  if (top === null) return null;
  if (moved.size === 0 || file === null) return { one: top, ruled: false };
  const holding = list.filter((one) => holdsRecordOn(dir, registry, one.meta, file));
  const winner = newestOf(holding) ?? top;
  return { one: winner, ruled: winner !== top };
}

function addPaired(registry: Registry, list: readonly Candidate[], file: string | null, moved: Set<string>): void {
  if (list.length < 2 || file === null) return;
  for (const one of list) {
    if (!moved.has(one.review) && pairsInto(registry, one.meta, file)) moved.add(one.review);
  }
}

export function pickReview(dir: string, site: SiteEntry, asked: PageAsked): PageReview | null {
  const { paths, real, mounted } = asked;
  const linked = real === null ? [] : (site.linked_files[real] ?? []);
  const recorded: Candidate[] = [];
  const moved = new Set<string>();
  let backing: Candidate | null = null;
  let linking: Candidate | null = null;
  const registry = !mounted && real !== null ? registryFor(dir) : null;
  const moves = registry !== null && real !== null && underATwin(registry, real);
  for (const held of read(dir)) {
    const meta = held.meta;
    if (isRetired(meta)) continue;
    const candidate = candidateFor(held);
    const throughMove = moves && recordedThroughMove(registry, meta, real);
    if (throughMove) moved.add(held.id);
    if (!mounted && (throughMove || recordsFile(meta, paths, real))) {
      recorded.push(candidate);
      continue;
    }
    if (meta.only_recorded_pages === true) continue;
    if (!mounted && site.mode === "folder" && servesFrom(meta, site.root)) {
      if (newer(candidate, backing)) backing = candidate;
      continue;
    }
    if (site.mode === "folder" && linked.includes(held.id) && newer(candidate, linking)) linking = candidate;
  }
  let won: Candidate | null = null;
  if (recorded.length > 0) {
    const rules = registry ?? registryFor(dir);
    addPaired(rules, recorded, real, moved);
    won = tierOneWinner(dir, rules, real, recorded, moved)?.one ?? null;
  }
  const best = won ?? backing ?? linking;
  if (best === null || !isSafeId(best.review)) return null;
  return { review: best.review, token: best.meta.token, notes: best.meta.notes === true, meta: best.meta };
}

export function reviewAnswersOnSite(site: SiteEntry, review: AnsweringReview, moves?: () => MoveRegistry | null): boolean {
  if (isRetired(review)) return false;
  const root = site.root;
  const here = (real: string): boolean => (site.mode === "page-only" ? real === root : isWithin(real, root));
  const recordedHere = placesOf(review).files.some(
    (place) => (here(place.file) || here(likely(place.file))) && here(realOrNull(place.text) ?? place.file)
  );
  if (recordedHere) return true;
  const asked = moves?.() ?? null;
  if (asked !== null && recordsACopyOn(asked, site, review)) return true;
  if (site.mode !== "folder" || review.only_recorded_pages === true) return false;
  if (servesFrom(review, root)) return true;
  return Object.values(site.linked_files).some((ids) => ids.includes(review.id));
}

function isDirect(meta: ReviewMeta, file: string): boolean {
  return placesOf(meta).files.some((place) => namesFile(place, file));
}

export function hasOwnReview(registry: Registry, file: string, reviews: readonly HeldReview[]): boolean {
  let moves: boolean | null = null;
  return reviews.some(({ meta }) => {
    if (isDirect(meta, file)) return true;
    moves ??= underATwin(registry, file);
    return moves && recordedThroughMove(registry, meta, file);
  });
}

function tierOne(dir: string, registry: Registry, file: string, reviews: readonly HeldReview[]): Holder | null {
  const moves = underATwin(registry, file);
  const direct = new Set<string>();
  const moved = new Set<string>();
  const list: Candidate[] = [];
  for (const held of reviews) {
    const isHere = isDirect(held.meta, file);
    const isMoved = moves && recordedThroughMove(registry, held.meta, file);
    if (!isHere && !isMoved) continue;
    if (isHere) direct.add(held.id);
    if (isMoved) moved.add(held.id);
    list.push(candidateFor(held));
  }
  addPaired(registry, list, file, moved);
  const winner = tierOneWinner(dir, registry, file, list, moved);
  if (winner === null) return null;
  const { review, meta } = winner.one;
  return { review, meta, tier: 1, moved: !direct.has(review), ruled: winner.ruled };
}

function holderAt(tier: 2 | 3, list: readonly HeldReview[]): Holder | null {
  const best = newestOf(list.map(candidateFor));
  return best === null ? null : { review: best.review, meta: best.meta, tier };
}

function mayBeHeld(file: string): string {
  return realOrNull(file) ?? path.resolve(file);
}

export function holderOfFile(dir: string, file: string, all: readonly HeldReview[] = read(dir)): Holder | null {
  const target = mayBeHeld(file);
  const registry = registryFor(dir);
  const reviews = all.filter((each) => !isRetired(each.meta));
  const first = tierOne(dir, registry, target, reviews);
  if (first !== null) return first;
  const above = (root: string): boolean => isWithin(target, root) && target !== root;
  const second = reviews.filter(
    ({ meta }) =>
      meta.only_recorded_pages !== true &&
      mayServeFrom(meta, above) &&
      servedRootsOf(meta).some(above) &&
      holdsRecordOn(dir, registry, meta, target)
  );
  if (second.length > 0) return holderAt(2, second);
  const linking = new Set(indexOf(registry.sites).linking(target).flatMap((item) => item.site.linked_files[target] ?? []));
  return holderAt(
    3,
    reviews.filter(({ id, meta }) => linking.has(id) && holdsRecordOn(dir, registry, meta, target))
  );
}
