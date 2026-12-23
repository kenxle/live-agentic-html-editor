/*
 * read-when: Changing how the Library reads its list into cards and reviews, or when a review is missing, doubled or grouped wrongly.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type {
  AttachedAgent,
  AwayAgent,
  ExpiryReason,
  ListedPage,
  ListedRequest,
  ListedReview,
  Openable,
  RequestState,
  ReviewKind,
  WatchingAgent
} from "../../contract/library-list.ts";
import { liveAgent } from "./agents.ts";
import { TEXT, fill } from "./wording.ts";

export const READ_SLICE: number = 500;

const LEGACY = "legacy";

export const NOTICE = {
  UNREADABLE: 1,
  MISSING: 2,
  WORKTREE: 4,
  WORKTREE_READONLY: 8,
  MOVED: 16,
  LEGACY_PICKUP: 32,
  NEEDS_AGENT: 64,
  DEV_SERVER: 128
} as const;

export interface SessionFacts {
  readonly id: string;
  readonly legacy: boolean;
  readonly name: string | null;
  readonly nameFromPage: boolean;
  readonly customName: string | null;
  readonly title: string;
  readonly watching: WatchingAgent | null;
  readonly away: AwayAgent | null;
  readonly last: string | null;
  readonly waiting: number;
  readonly reviewIds: readonly string[];
}

export interface LibraryReview {
  readonly review: ListedReview;
  readonly session: SessionFacts;
  readonly cardId: string;
  readonly cardTitle: string;
  readonly lastMs: number;
  readonly notices: number;
  readonly searchText: string;
}

export interface ReviewGroup {
  readonly reviews: readonly LibraryReview[];
  readonly newestMs: number;
  readonly newest: string | null;
  readonly waiting: number;
  readonly sharedNotices: number;
}

export interface CardSplit {
  readonly needsYou: ReviewGroup | null;
  readonly others: ReviewGroup | null;
  readonly missing: readonly LibraryReview[];
}

export interface LibraryCard {
  readonly id: string;
  readonly title: string;
  readonly session: SessionFacts;
  readonly projects: readonly string[];
  readonly last: string | null;
  readonly searchText: string;
  readonly reviews: readonly LibraryReview[];
  readonly split: CardSplit;
}

export interface Library {
  readonly attached: AttachedAgent | null;
  readonly starsUnreadable: boolean;
  readonly stateDir: string | null;
  readonly launchesDirectly: boolean;
  readonly projects: readonly string[];
  readonly cards: readonly LibraryCard[];
  readonly byReview: ReadonlyMap<string, LibraryReview>;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function texts(value: unknown): readonly string[] {
  return list(value).filter((entry): entry is string => typeof entry === "string");
}

function openableOf(value: unknown): Openable {
  return value === "via-agent" || value === "missing" ? value : "yes";
}

function kindOf(value: unknown): ReviewKind {
  return value === "worktree" || value === "dev-server" || value === "legacy" ? value : "static";
}

function stateOf(value: unknown): RequestState | null {
  return value === "waiting" || value === "done" || value === "refused" || value === "expired" ? value : null;
}

function reasonOf(value: unknown): ExpiryReason | null {
  return value === "attach_changed" || value === "monitor_dead" || value === "timeout" ? value : null;
}

function requestOf(value: unknown): ListedRequest | null {
  if (!isJsonObject(value)) return null;
  const state = stateOf(value["state"]);
  if (state === null) return null;
  return {
    id: text(value["id"]) ?? "",
    action: value["action"] === "launch" ? "launch" : "pickup",
    at: text(value["at"]) ?? "",
    state,
    by_name: text(value["by_name"]),
    text: text(value["text"]),
    answered_at: text(value["answered_at"]),
    reason: reasonOf(value["reason"])
  };
}

function pagesOf(value: unknown): readonly ListedPage[] {
  return list(value)
    .filter(isJsonObject)
    .map((page) => ({ title: text(page["title"]), path: text(page["path"]), source: text(page["source"]) }));
}

function reviewOf(id: string, raw: JsonObject): ListedReview {
  return {
    id,
    title: text(raw["title"]),
    display_name: text(raw["display_name"]),
    file: text(raw["file"]),
    folder: text(raw["folder"]),
    path_hint: text(raw["path_hint"]),
    project_path: text(raw["project_path"]),
    fold_kind: raw["fold_kind"] === "document" || raw["fold_kind"] === "folder" ? raw["fold_kind"] : null,
    project: text(raw["project"]),
    last: text(raw["last"]),
    waiting: count(raw["waiting"]),
    total: count(raw["total"]),
    counts_as_of: text(raw["counts_as_of"]),
    ended: raw["ended"] === true,
    retired: raw["retired"] === true,
    served_url: text(raw["served_url"]),
    openable: openableOf(raw["openable"]),
    kind: kindOf(raw["kind"]),
    starred: raw["starred"] === true,
    custom_name: text(raw["custom_name"]),
    unreadable: raw["unreadable"] === true,
    request: requestOf(raw["request"]),
    pages: pagesOf(raw["pages"]),
    folded_from: texts(raw["folded_from"]),
    address: text(raw["address"]),
    moved: raw["moved"] === true
  };
}

function attachedOf(value: unknown): AttachedAgent | null {
  if (!isJsonObject(value)) return null;
  return { session: text(value["session"]) ?? "", name: text(value["name"]), watching: value["watching"] === true, closed: value["closed"] === true };
}

function watchingOf(value: unknown): WatchingAgent | null {
  if (!isJsonObject(value)) return null;
  return {
    session: text(value["session"]) ?? "",
    name: text(value["name"]),
    state: value["state"] === "working" ? "working" : "listening",
    last_active: text(value["last_active"])
  };
}

function awayOf(value: unknown): AwayAgent | null {
  if (!isJsonObject(value)) return null;
  return { session: text(value["session"]) ?? "", name: text(value["name"]), last_active: text(value["last_active"]) };
}

function noticesOf(review: ListedReview, hasAgent: boolean): number {
  const missing = review.openable === "missing";
  const viaAgent = review.openable === "via-agent";
  let bits = 0;
  if (review.unreadable) bits |= NOTICE.UNREADABLE;
  if (missing) return bits | NOTICE.MISSING;
  if (review.kind === "worktree") bits |= viaAgent ? NOTICE.WORKTREE : NOTICE.WORKTREE_READONLY;
  if (review.moved) bits |= NOTICE.MOVED;
  if (review.kind === "legacy") bits |= NOTICE.LEGACY_PICKUP;
  if (viaAgent && !hasAgent) bits |= NOTICE.NEEDS_AGENT;
  if (review.kind === "dev-server") bits |= NOTICE.DEV_SERVER;
  return bits;
}

function joined(values: readonly (string | null)[]): string {
  return values.filter((value) => value !== null).join("\n").toLowerCase();
}

function later(best: string | null, next: string | null): string | null {
  return best === null || best === "" || Date.parse(next ?? "") > Date.parse(best) ? next : best;
}

function groupOf(reviews: readonly LibraryReview[]): ReviewGroup | null {
  if (reviews.length === 0) return null;
  let newest: string | null = null;
  let waiting = 0;
  let shared = -1;
  for (const entry of reviews) {
    newest = later(newest, entry.review.last);
    waiting += entry.review.waiting;
    shared &= entry.notices;
  }
  return { reviews, newest, newestMs: Date.parse(newest ?? ""), waiting, sharedNotices: shared };
}

export function splitReviews(reviews: readonly LibraryReview[], isStarred: (review: ListedReview) => boolean): CardSplit {
  const needsYou: LibraryReview[] = [];
  const others: LibraryReview[] = [];
  const missing: LibraryReview[] = [];
  for (const entry of reviews) {
    if (entry.review.openable === "missing") missing.push(entry);
    else if (entry.review.waiting > 0 || isStarred(entry.review)) needsYou.push(entry);
    else others.push(entry);
  }
  return { needsYou: groupOf(needsYou), others: groupOf(others), missing };
}

function cardOf(id: string, title: string, session: SessionFacts, projects: readonly string[], last: string | null, reviews: readonly LibraryReview[]): LibraryCard {
  return {
    id,
    title,
    session,
    projects,
    last,
    searchText: joined([session.customName, session.name, title]),
    reviews,
    split: splitReviews(reviews, (review) => review.starred)
  };
}

function legacyCards(session: SessionFacts, entries: readonly Mutable<LibraryReview>[]): readonly LibraryCard[] {
  const byProject = new Map<string, Mutable<LibraryReview>[]>();
  for (const entry of entries) {
    const project = entry.review.project ?? "";
    const group = byProject.get(project);
    if (group === undefined) byProject.set(project, [entry]);
    else group.push(entry);
  }
  return [...byProject].map(([project, reviews]) => {
    const id = project === "" ? LEGACY : LEGACY + ":" + project;
    const title = project === "" ? TEXT.LEGACY_SESSION : fill(TEXT.LEGACY_PROJECT, { project });
    let last: string | null = null;
    for (const entry of reviews) {
      entry.cardId = id;
      entry.cardTitle = title;
      last = later(last, entry.review.last);
    }
    return cardOf(id, title, session, project === "" ? [] : [project], last, reviews);
  });
}

function sessionTitle(session: SessionFacts, newest: LibraryReview | undefined): string {
  if (session.legacy) return TEXT.LEGACY_SESSION;
  if (session.name !== null && session.name !== "") return session.name;
  const display = newest?.review.display_name ?? "";
  return fill(TEXT.UNNAMED_SESSION, { name: display === "" ? session.id : display });
}

interface SessionRead {
  readonly projects: readonly string[];
  readonly entries: readonly LibraryReview[];
  readonly cards: readonly LibraryCard[];
}

export interface ReadMemo {
  hasAgent: boolean;
  sessions: WeakMap<object, SessionRead>;
}

export function createReadMemo(): ReadMemo {
  return { hasAgent: false, sessions: new WeakMap() };
}

export function* readInSlices(
  value: unknown,
  reviewsPerSlice: number,
  memo: ReadMemo = createReadMemo()
): Generator<undefined, Library | null, undefined> {
  if (!isJsonObject(value)) return null;
  const sessions: unknown = value["sessions"];
  if (!Array.isArray(sessions)) return null;

  const attached = attachedOf(value["attached"]);
  const hasAgent = liveAgent(attached) !== null;
  if (memo.hasAgent !== hasAgent) {
    memo.hasAgent = hasAgent;
    memo.sessions = new WeakMap();
  }
  const launch = value["launch"];
  const sessionIds = new Set<string>();
  const byReview = new Map<string, LibraryReview>();
  const projects = new Set<string>();
  const cards: LibraryCard[] = [];
  let read = 0;

  for (const raw of list(sessions)) {
    if (!isJsonObject(raw)) continue;
    const id = text(raw["id"]);
    if (id === null || id === "" || sessionIds.has(id)) continue;
    sessionIds.add(id);
    const kept = memo.sessions.get(raw);
    if (kept !== undefined) {
      for (const project of kept.projects) projects.add(project);
      for (const entry of kept.entries) byReview.set(entry.review.id, entry);
      for (const card of kept.cards) cards.push(card);
      continue;
    }
    const named = texts(raw["projects"]);
    for (const project of named) projects.add(project);
    const reviewIds: string[] = [];
    const session: Mutable<SessionFacts> = {
      id,
      legacy: id === LEGACY || id.startsWith(LEGACY + ":"),
      name: text(raw["name"]),
      nameFromPage: raw["name_from_page"] === true,
      customName: text(raw["custom_name"]),
      title: "",
      watching: watchingOf(raw["watching"]),
      away: awayOf(raw["away"]),
      last: text(raw["last"]),
      waiting: 0,
      reviewIds
    };
    const entries: Mutable<LibraryReview>[] = [];

    for (const rawReview of list(raw["reviews"])) {
      if (!isJsonObject(rawReview)) continue;
      const reviewId = text(rawReview["id"]);
      if (reviewId === null || reviewId === "" || byReview.has(reviewId)) continue;
      const review = reviewOf(reviewId, rawReview);
      const entry: Mutable<LibraryReview> = {
        review,
        session,
        cardId: id,
        cardTitle: "",
        lastMs: Date.parse(review.last ?? ""),
        notices: noticesOf(review, hasAgent),
        searchText: joined([review.custom_name, review.display_name, review.title, review.file, review.folder, review.path_hint, review.project])
      };
      entries.push(entry);
      byReview.set(reviewId, entry);
      reviewIds.push(reviewId);
      if (review.openable !== "missing") session.waiting += review.waiting;
      read += 1;
      if (read >= reviewsPerSlice) {
        read = 0;
        yield;
      }
    }

    session.title = sessionTitle(session, entries.at(-1));
    if (id !== LEGACY) for (const entry of entries) entry.cardTitle = session.title;
    const made = id === LEGACY ? legacyCards(session, entries) : [cardOf(id, session.title, session, named, session.last, entries)];
    for (const card of made) cards.push(card);
    memo.sessions.set(raw, { projects: named, entries, cards: made });
  }

  return {
    attached,
    starsUnreadable: value["notice"] === "PROTO_CATALOG_UNREADABLE",
    stateDir: text(value["state_dir"]),
    launchesDirectly: isJsonObject(launch) && launch["direct"] === true,
    projects: [...projects].sort(),
    cards,
    byReview
  };
}

export function readLibrary(value: unknown): Library | null {
  const slices = readInSlices(value, Number.POSITIVE_INFINITY);
  let step = slices.next();
  while (step.done !== true) step = slices.next();
  return step.value;
}
