/*
 * read-when: Changing when a replay pass runs, or what it does before and after the records.
 */

import { hasRunFields, isChoice } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import type { ResolveOptions } from "../anchoring/anchor.ts";
import { keepPageReading, pageStampOf } from "../anchoring/kept-reading.ts";
import type { PageElement } from "../anchoring/page-element.ts";
import { scopeOf } from "../anchoring/page-tree.ts";
import { pageReadingOf, withPageReading } from "../anchoring/reading-session.ts";
import { readReference } from "../anchoring/reference.ts";
import { epoch, isWriting, noteExternalMutation, onIdle, takePendingExternal } from "../editing/write-epoch.ts";
import { onRelease, openEditTest } from "../protection/protect.ts";
import { applyItem } from "./apply-record.ts";
import { endRunsPass } from "./apply-run.ts";
import { paintChoicesOn, stopWatchingChoiceMarks, watchChoiceMarks } from "./choice-paint.ts";
import { endComparisonsPass } from "./comparison-memory.ts";
import { resolveConflict } from "./conflict-answer.ts";
import { letGoOfConflicts, whenChosen } from "./conflicts.ts";
import { createMutationGate } from "./mutation-gate.ts";
import type { GateChange } from "./mutation-gate.ts";
import { observePage, watchPageChanges } from "./page-changes.ts";
import type { PageChanges } from "./page-changes.ts";
import { onPageWrite } from "./page-write.ts";
import { pageClock, quietClock } from "./page-clock.ts";
import { createPassSchedule } from "./pass-schedule.ts";
import { guessedIds, letGoOfGuess, pointAt, probableElement } from "./probable-place.ts";
import { bindings, endPlacesPass, findPlace, groupOf, placeOf } from "./record-place.ts";
import { counters, replaying, resultOf } from "./replay-context.ts";
import type { Outcome, PageWatch, PassSummary, RecordResult, ReplayOverrides, Replaying } from "./replay-context.ts";
import { runAnchorView } from "./run-view.ts";
import { createSettling } from "./settling.ts";

export const REASON: {
  readonly REMOUNT: "remount";
  readonly MUTATION: "mutation";
  readonly REPLY: "reply";
  readonly COMMIT: "commit";
  readonly UNDO: "undo";
  readonly MANUAL: "manual";
  readonly BOOT: "boot";
  readonly SETTLE: "settle";
} = {
  REMOUNT: "remount",
  MUTATION: "mutation",
  REPLY: "reply",
  COMMIT: "commit",
  UNDO: "undo",
  MANUAL: "manual",
  BOOT: "boot",
  SETTLE: "settle"
};
export type PassReason = (typeof REASON)[keyof typeof REASON];

const REASONS: readonly PassReason[] = Object.values(REASON);

const passes = createPassSchedule(pageClock, () => {
  const reason = waitingFor ?? REASON.MUTATION;
  waitingFor = null;
  runLayerPass(reason);
});
const settling = createSettling(quietClock, () => {
  schedule(REASON.SETTLE, { immediate: true });
});
const gate = createMutationGate<Node>({
  clock: () => quietClock,
  schedule: (cause) => {
    if (cause === "change" && !isWriting()) settling.pageChanged();
    return schedule(REASON.MUTATION);
  },
  insideOpenEdit: openEditTest
});
const errorsSaid = new Set<string>();

let isTornDown = false;
let waitingFor: PassReason | null = null;
let watched: { readonly root: Document | Element; readonly isKept: boolean; readonly changes: PageChanges | null } | null = null;
let detachedAskedAt: object | null = null;
let lastSummary: PassSummary | null = null;

function changesOf(root: Document | Element | null): PageChanges | null {
  if (!root) return null;
  const hasLeft = "isConnected" in root && !root.isConnected;
  if (watched?.root !== root || (watched.isKept && hasLeft)) {
    stopWatching();
    const kept = hasLeft ? null : keepPageReading<Document | Element>(root);
    if (kept) watchChoiceMarks(root, kept);
    const source = kept ?? observePage(root);
    watched = { root, isKept: kept !== null, changes: source && watchPageChanges(source, openEditTest) };
  }
  return watched.changes;
}

function watchOf(on: Replaying): PageWatch {
  return { settling, changes: () => changesOf(on.root) };
}

function stopWatching(): void {
  watched?.changes?.stop();
  watched = null;
  stopWatchingChoiceMarks();
  detachedAskedAt = null;
}

function reading<T>(on: Replaying, run: () => T): T {
  const stop = onPageWrite(on.leaves.wrote);
  try {
    return withPageReading<Document | Element, T>(on.root, run);
  } finally {
    stop();
  }
}

function sayError(error: unknown): void {
  const message = String(error);
  if (errorsSaid.has(message)) return;
  errorsSaid.add(message);
  queueMicrotask(() => {
    throw error;
  });
}

function attempt(run: () => Outcome): Outcome {
  try {
    return run();
  } catch (error) {
    counters.recordsFailed += 1;
    sayError(error);
    return { kind: "failed", error };
  }
}

function pointAtLost(item: Item, outcome: Outcome, on: Replaying, page: PageWatch): Outcome {
  if (outcome.kind !== "lost") return outcome;
  return attempt(() => {
    pointAt(item, on, page.changes());
    return outcome;
  });
}

export function applyRecord(item: Item, overrides: ReplayOverrides = {}): RecordResult {
  const on = replaying(overrides);
  const page = watchOf(on);
  const stop = onPageWrite(on.leaves.wrote);
  try {
    const outcome = applyItem(item, on, page);
    if (outcome.kind === "lost") pointAt(item, on, page.changes());
    return resultOf(item, outcome);
  } finally {
    stop();
  }
}

function isFoundByWords(item: Item | null): boolean {
  if (!item || item.region.lost) return false;
  const saved = readReference(item.region.ref);
  return saved.kind === "region" && saved.probe.kind === "words";
}

function letGo(on: Replaying): void {
  const isGone = (id: string): boolean => on.hasItem !== null && !on.hasItem(id);
  const page = pageStampOf(on.root)?.page ?? null;
  const mayHaveLeft = page === null || page !== detachedAskedAt;
  detachedAskedAt = page;
  for (const id of bindings.ids()) {
    const isDetached = mayHaveLeft && bindings.live(id) === null;
    if (isGone(id) || (isDetached && isFoundByWords(on.itemWithId(id)))) bindings.forget(id);
  }
  for (const id of guessedIds()) if (isGone(id)) letGoOfGuess(id);
  letGoOfConflicts(on);
  endPlacesPass();
  endComparisonsPass();
  endRunsPass();
}

function tellPass(on: Replaying, summary: PassSummary): void {
  try {
    on.onPass?.(summary);
  } catch {
    return;
  }
}

function runOwedPass(): void {
  if (takePendingExternal()) schedule(REASON.MUTATION);
}

export function runPass(reason: PassReason, overrides: ReplayOverrides = {}): PassSummary {
  counters.passes += 1;
  gate.cancel();
  const startedAt = pageClock.now();
  const startedIn = epoch();
  try {
    const on = replaying(overrides);
    const page = watchOf(on);
    changesOf(on.root);
    const results = reading(on, () => {
      const applied = on.items.map((item) => ({ item, outcome: attempt(() => applyItem(item, on, page)) }));
      const pointed = applied.map(({ item, outcome }) => resultOf(item, pointAtLost(item, outcome, on, page)));
      paintChoicesOn(on);
      return pointed;
    });
    const wrote = results.filter((result) => result.wrote).length;
    const summary: PassSummary = {
      reason,
      epoch: startedIn,
      wrote,
      skipped: results.length - wrote,
      conflicts: results.filter((result) => result.branch === "content_changed").length,
      lost: results.filter((result) => result.lost).length,
      failed: results.filter((result) => result.failed).length,
      results
    };
    lastSummary = summary;
    letGo(on);
    tellPass(on, summary);
    return summary;
  } finally {
    passes.ran(startedAt, pageClock.now());
    settling.passEnded();
    queueMicrotask(runOwedPass);
  }
}

function runLayerPass(reason: PassReason, overrides?: ReplayOverrides): void {
  runPass(reason, overrides);
  if (isTornDown) stopWatching();
}

export function beginReading(): void {
  const { root } = replaying();
  changesOf(root);
  const scope = scopeOf<PageElement>(root);
  if (scope) pageReadingOf(scope).words(scope);
}

export function schedule(reason: PassReason, options: { readonly immediate?: boolean } = {}): boolean {
  if (!REASONS.includes(reason)) {
    throw new Error("replay.schedule: reason must be one of " + REASONS.join(", ") + ", got " + reason);
  }
  if (reason === REASON.BOOT || reason === REASON.REMOUNT) {
    isTornDown = false;
    settling.open();
  }
  if (isWriting()) {
    noteExternalMutation();
    return false;
  }
  if (options.immediate) {
    dropWaitingPass();
    runLayerPass(reason);
    return true;
  }
  waitingFor ??= reason;
  passes.request(reason === REASON.MUTATION);
  return true;
}

function dropWaitingPass(): void {
  waitingFor = null;
  passes.cancel();
}

export function lastPass(): PassSummary | null {
  return lastSummary;
}

export function paintChoices(overrides: ReplayOverrides = {}): number {
  const on = replaying(overrides);
  return withPageReading<Document | Element, number>(on.root, () => paintChoicesOn(on));
}

export function locate(id: string, overrides: ReplayOverrides = {}): Element | null {
  const on = replaying(overrides);
  const item = on.itemWithId(id);
  if (!item) return null;
  if (isChoice(item)) {
    const group = groupOf(item, on);
    return group.kind === "certain" ? group.element : null;
  }
  if (item.region.lost) return probableElement(id);
  const bound = bindings.live(id);
  if (bound) return bound;
  const place = placeOf(item, on);
  return place.kind === "certain" ? place.element : null;
}

export function elementOf(item: Item, root: Document | Element, options?: ResolveOptions): Element | null {
  const place = findPlace(hasRunFields(item) ? runAnchorView(item) : item, { root }, options);
  return place.kind === "certain" ? place.element : null;
}

export function bindElement(id: string, element: Element | null): void {
  if (element) bindings.bind(id, element);
}

export function boundIds(): readonly string[] {
  return bindings.ids();
}

export function noteMutations(changes: readonly GateChange<Node>[]): boolean {
  return gate.note(changes);
}

export function quietPassPending(): boolean {
  return gate.pending();
}

export function cancelQuietPass(): void {
  gate.cancel();
  dropWaitingPass();
  settling.cancel();
  stopWatching();
  isTornDown = true;
}

export function noteSettling(ms?: number): number {
  return settling.noteSettling(ms);
}

export function isSettling(): boolean {
  return settling.isSettling();
}

export function onSettled(listener: () => void): () => void {
  return settling.onSettled(listener);
}

whenChosen(resolveConflict);
onIdle(runOwedPass);
onRelease((released) => {
  watched?.changes?.bump();
  dropWaitingPass();
  runLayerPass(REASON.COMMIT, { commit: released });
});
