/*
 * read-when: Replay needs something new from the page, or a caller reads a pass's result.
 */

import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import { takenBackIds } from "../../../domain/revert.ts";
import { leafWalk } from "../anchoring/blocks.ts";
import type { Guess } from "../anchoring/pointing.ts";
import type { Highlights } from "../protection/highlight.ts";
import { isProtected, protectedItemId } from "../protection/protect.ts";
import type { ReleasedEdit } from "../protection/protect.ts";
import { createLeafIndex } from "./leaf-index.ts";
import type { LeafIndex } from "./leaf-index.ts";
import type { PageChanges } from "./page-changes.ts";
import { BRANCH } from "./record-compare.ts";
import type { Branch } from "./record-compare.ts";
import { sameRecordsToken } from "./record-memory.ts";
import { laterRunsAmong, leafWords } from "./run-view.ts";
import type { LaterRun } from "./run-view.ts";
import type { Settling } from "./settling.ts";

export interface ReplayCards {
  setCardBadge?(id: string, failure: Failure): unknown;
  clearCardBadge?(id: string, code: string): unknown;
  cardBadges?(id: string): readonly { readonly code: string; readonly message?: string }[];
  setCardNotice?(id: string, notice: string | null): unknown;
  attachCardNode?(id: string, node: Element): unknown;
  detachCardNode?(id: string, node: Element): unknown;
  holdsFocus?(id: string): boolean;
  removeCard?(id: string): unknown;
}
export interface OpenEdit {
  isProtected(element: Element | null): boolean;
  protectedItemId?(): string | null;
}
export interface Retiring {
  retire(id: string): { readonly retired: boolean; readonly reason?: string | null } | null;
}
export interface ReplayContext {
  root: Document | Element | null;
  document: Document | null;
  items: (() => readonly Item[]) | readonly Item[] | null;
  cards: ReplayCards | null;
  protect: OpenEdit | null;
  highlights: Highlights | null;
  pointing: { bestGuess(stored: unknown, root: Document | Element | null): Guess<Element> } | null;
  editing: Retiring | null;
  persist: ((item: Item) => void) | null;
  reopen: ((id: string) => unknown) | null;
  hasItem: ((id: string) => boolean) | null;
  isKept: ((item: Item) => boolean) | null;
  onPass: ((summary: PassSummary) => void) | null;
  onResolved: ((id: string) => void) | null;
}
export type ReplayOverrides = Partial<ReplayContext> & { readonly commit?: ReleasedEdit; readonly element?: Element };
export interface PassFacts {
  readonly protect: OpenEdit;
  readonly items: readonly Item[];
  readonly commit: ReleasedEdit | null;
  readonly element: Element | null;
  readonly leaves: LeafIndex<Element>;
  itemWithId(id: string): Item | null;
  isTakenBack(id: string): boolean;
  laterRun(item: Item): LaterRun;
  wordingOf(item: Item): string;
  recordsToken(): object;
}
export type Replaying = Readonly<Omit<ReplayContext, "items" | "protect">> & PassFacts;
export interface PageWatch {
  readonly settling: Pick<Settling, "isSettling" | "owe">;
  changes(): PageChanges | null;
}

export type SkipReason = "not outstanding" | "not replayed" | "taken back" | "no reference" | "not writable" | "nothing to write";
export type Outcome =
  | { readonly kind: "skipped"; readonly why: SkipReason; readonly element: Element | null }
  | { readonly kind: "protected"; readonly element: Element | null }
  | { readonly kind: "lost"; readonly reason: string; readonly deferred: boolean }
  | { readonly kind: "applied"; readonly element: Element | null }
  | { readonly kind: "written"; readonly element: Element; readonly earlierRevision: boolean }
  | { readonly kind: "run placed"; readonly element: Element; readonly branch: Branch | null; readonly wrote: boolean }
  | {
      readonly kind: "conflict";
      readonly element: Element;
      readonly yours: string | null;
      readonly theirs: string;
      readonly wrote: boolean;
    }
  | { readonly kind: "failed"; readonly error: unknown };
export interface RecordResult {
  readonly item: Item;
  readonly branch: Branch | null;
  readonly wrote: boolean;
  readonly lost: boolean;
  readonly deferred: boolean;
  readonly failed: boolean;
  readonly reason: string;
  readonly element: Element | null;
}
export interface PassSummary {
  readonly reason: string;
  readonly epoch: number;
  readonly wrote: number;
  readonly skipped: number;
  readonly conflicts: number;
  readonly lost: number;
  readonly failed: number;
  readonly results: readonly RecordResult[];
}
export interface ReplayCounters {
  passes: number;
  regionsWritten: number;
  regionsSkippedProtected: number;
  regionsSkippedEqual: number;
  regionsEarlierRevision: number;
  regionsConflicted: number;
  regionsRefusedDuplicate: number;
  regionsWroteMissingPiece: number;
  regionsLost: number;
  regionsLostDeferred: number;
  regionsLostCleared: number;
  regionsProbable: number;
  regionsProbableCleared: number;
  recordsFailed: number;
  choicesPainted: number;
}

const ZERO: Readonly<ReplayCounters> = {
  passes: 0,
  regionsWritten: 0,
  regionsSkippedProtected: 0,
  regionsSkippedEqual: 0,
  regionsEarlierRevision: 0,
  regionsConflicted: 0,
  regionsRefusedDuplicate: 0,
  regionsWroteMissingPiece: 0,
  regionsLost: 0,
  regionsLostDeferred: 0,
  regionsLostCleared: 0,
  regionsProbable: 0,
  regionsProbableCleared: 0,
  recordsFailed: 0,
  choicesPainted: 0
};

export const counters: ReplayCounters = { ...ZERO };

export function resetCounters(): void {
  Object.assign(counters, ZERO);
}

export const context: ReplayContext = {
  root: null,
  document: null,
  items: null,
  cards: null,
  protect: null,
  highlights: null,
  pointing: null,
  editing: null,
  persist: null,
  reopen: null,
  hasItem: null,
  isKept: null,
  onPass: null,
  onResolved: null
};

export function configure(next: Partial<ReplayContext>): ReplayContext {
  return Object.assign(context, next);
}

function onceAsked<T>(make: () => T): () => T {
  let made: { readonly value: T } | null = null;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}

export function replaying(overrides: ReplayOverrides = {}): Replaying {
  const { items: given, protect, commit, element, ...rest } = { ...context, commit: null, element: null, ...overrides };
  const items = (typeof given === "function" ? given() : given) ?? [];
  const document = rest.document ?? ("document" in globalThis ? globalThis.document : null);
  const byId = onceAsked(() => new Map(items.map((item) => [item.id, item])));
  const wordings = new Map<Item, string>();
  const wordingOf = (item: Item): string => {
    const known = wordings.get(item);
    if (known !== undefined) return known;
    const wording = JSON.stringify(item);
    wordings.set(item, wording);
    return wording;
  };
  const takenBack = onceAsked(() => takenBackIds(items));
  return {
    ...rest,
    document,
    root: rest.root ?? document,
    protect: protect ?? { isProtected, protectedItemId },
    items,
    commit,
    element,
    leaves: createLeafIndex<Element>(() => leafWalk<Node, Element>(document?.body ?? null), leafWords),
    itemWithId: (id) => byId().get(id) ?? null,
    isTakenBack: (id) => takenBack().has(id),
    laterRun: laterRunsAmong(items),
    wordingOf,
    recordsToken: onceAsked(() => sameRecordsToken(items.map(wordingOf)))
  };
}

const SKIPPED: { readonly [Why in SkipReason]: string } = {
  "not outstanding": "not outstanding",
  "not replayed": "not replayed",
  "taken back": "taken back",
  "no reference": "no reference",
  "not writable": "a block in this record is not one Lahe writes",
  "nothing to write": "nothing to write"
};

export function resultOf(item: Item, outcome: Outcome): RecordResult {
  const nothing = { item, branch: null, wrote: false, lost: false, deferred: false, failed: false, element: null };
  switch (outcome.kind) {
    case "skipped":
      return { ...nothing, reason: SKIPPED[outcome.why], element: outcome.element };
    case "protected":
      return { ...nothing, reason: "the reviewer is in this region", element: outcome.element };
    case "lost":
      if (!outcome.deferred) return { ...nothing, reason: outcome.reason, lost: true };
      return { ...nothing, reason: "the page is still settling, so this is rechecked before anything is said", deferred: true };
    case "applied":
      return {
        ...nothing,
        branch: BRANCH.ALREADY_APPLIED,
        reason: outcome.element ? "idempotent" : "the block is gone, which is what this record asked for",
        element: outcome.element
      };
    case "written":
      return {
        ...nothing,
        branch: outcome.earlierRevision ? BRANCH.EARLIER_REVISION : BRANCH.REAPPLY,
        wrote: true,
        reason: outcome.earlierRevision ? "an earlier revision had landed" : "re-applied",
        element: outcome.element
      };
    case "run placed": {
      const { branch, wrote, element } = outcome;
      return { ...nothing, branch, wrote, reason: wrote ? "re-applied" : "idempotent", element };
    }
    case "conflict":
      return {
        ...nothing,
        branch: BRANCH.CONTENT_CHANGED,
        wrote: outcome.wrote,
        reason: "neither your version nor the one you edited is on the page",
        element: outcome.element
      };
    case "failed":
      return { ...nothing, failed: true, reason: "failed: " + (outcome.error instanceof Error ? outcome.error.message : String(outcome.error)) };
  }
}
