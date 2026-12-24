/*
 * read-when: Changing what a page, a test or a person at the console can read of Lahe.
 */

import { OVERLAY_ROOT_ID } from "../../../contract/markers.ts";
import type { Item } from "../../../contract/record.ts";
import type { PageView } from "../../../domain/page-identity.ts";
import type { Editing } from "../editing/editing-types.ts";
import { shared as listeners } from "../listeners.ts";
import type { ListenerGroup, ListenerRegistry } from "../listeners.ts";
import { counters as protectionCounters } from "../protection/protect.ts";
import type { BuiltRail } from "../rail/rail-options.ts";
import type { StorageStatus } from "../rail/rail-names.ts";
import type { FailureList, RailState } from "../rail/rail-types.ts";
import type { StyleDesk } from "../rail/style-desk.ts";
import type { StyleSwitch } from "../rail/style-switch.ts";
import type { ActiveTab } from "../rail/tabs/active.ts";
import type { DoneTab } from "../rail/tabs/done-types.ts";
import type { EditsTab } from "../rail/tabs/edits.ts";
import type { Zoom } from "../rail/zoom.ts";
import type { Choices } from "../review/choices.ts";
import type { Comments } from "../review/comments.ts";
import { resolveConflict } from "../review/conflict-answer.ts";
import { conflictFor, conflictIds } from "../review/conflicts.ts";
import type { Exporter } from "../review/export.ts";
import { stableBlocks } from "../review/reload/changed-blocks.ts";
import { lastReloadRestore } from "../review/reload/reading-place.ts";
import { lastSteady } from "../review/reload/steady-page.ts";
import { counters as replayCounters } from "../review/replay-context.ts";
import {
  REASON,
  isSettling,
  lastPass,
  noteSettling,
  paintChoices,
  quietPassPending,
  runPass,
  schedule
} from "../review/replay.ts";
import type { Sync } from "../review/sync/sync-types.ts";
import type { PageStore } from "../storage/page-store.ts";
import type { Store } from "../storage/store.ts";
import type { SKIPPED_FRAMED } from "./frame-rule.ts";
import type { InjectCounters, Injector, Remount, RemountReason } from "./inject.ts";
import type { Loading } from "./loading.ts";
import { merge } from "./load-joins.ts";
import type { BootCounters, Parts } from "./parts.ts";
import type { ReaderActivity } from "./reader-activity.ts";
import { VERSION } from "./build-version.ts";
import type { BootConfig } from "./script-config.ts";

export interface RunningReplay {
  readonly counters: typeof replayCounters;
  readonly isSettling: typeof isSettling;
  readonly noteSettling: typeof noteSettling;
  readonly quietPassPending: typeof quietPassPending;
  readonly runPass: typeof runPass;
  readonly schedule: typeof schedule;
  readonly conflictIds: typeof conflictIds;
  readonly conflictFor: typeof conflictFor;
  readonly resolveConflict: typeof resolveConflict;
}
export interface RunningReload {
  readonly stableBlocks: typeof stableBlocks;
  readonly lastSteady: typeof lastSteady;
  readonly lastReloadRestore: typeof lastReloadRestore;
}

export interface Handle {
  readonly booted: true;
  readonly version: string;
  readonly review: string;
  readonly replay: RunningReplay;
  readonly protection: { readonly counters: typeof protectionCounters };
  readonly reload: RunningReload;
  readonly config: Omit<BootConfig, "token">;
  readonly page: PageView;
  readonly store: PageStore;
  readonly allStore: Store;
  readonly rail: BuiltRail;
  readonly comments: Comments;
  readonly editing: Editing;
  readonly choices: Choices<Element>;
  readonly zoom: Zoom;
  readonly styleSwitch: StyleSwitch;
  readonly sync: Sync;
  readonly exporter: Exporter;
  readonly injector: Injector;
  readonly loading: Loading;
  readonly counters: BootCounters;
  readonly askForStyle: StyleDesk["ask"];
  readonly styleList: StyleDesk["list"];
  readonly interactionBusy: ReaderActivity["busyMs"];
  readonly sinceInteraction: ReaderActivity["since"];
  readonly tab: () => ActiveTab;
  readonly editsTab: () => EditsTab;
  readonly doneTab: () => DoneTab;
  readonly items: () => readonly Item[];
  readonly settled: () => boolean;
  readonly changedBlocks: () => readonly string[];
  readonly statusLog: () => readonly StorageStatus[];
  readonly railState: () => RailState;
  readonly present: (next?: boolean) => boolean;
  readonly merge: () => void;
  readonly remount: (reason?: RemountReason) => Remount;
  readonly teardown: () => void;
}
export interface NotBooted {
  readonly booted: false;
  readonly skipped: typeof SKIPPED_FRAMED;
  readonly reason: string;
  readonly version: string;
}
export interface PassReport {
  readonly reason: string;
  readonly wrote: number;
  readonly conflicts: number;
  readonly lost: number;
  readonly results: readonly {
    readonly id: string;
    readonly label: string | null;
    readonly branch: string | null;
    readonly wrote: boolean;
    readonly reason: string;
  }[];
}
export interface PublicHandle {
  readonly booted: true;
  readonly version: string;
  readonly review: string;
  readonly rootId: string;
  readonly handle: Handle;
  readonly counters: Readonly<Record<string, number>>;
  readonly rail: BuiltRail;
  readonly exporter: Exporter;
  readonly store: () => PageStore;
  readonly page: () => PageView;
  readonly items: () => readonly Item[];
  readonly itemById: (id: string) => Item | null;
  readonly allItems: () => readonly Item[];
  readonly merge: () => void;
  readonly listenerCount: ListenerRegistry["count"];
  readonly listenerGroups: () => Partial<Record<ListenerGroup, number>>;
  readonly style: StyleSwitch["info"];
  readonly stylePanel: () => unknown;
  readonly present: Handle["present"];
  readonly interactionBusy: Handle["interactionBusy"];
  readonly sinceInteraction: Handle["sinceInteraction"];
  readonly settled: () => boolean;
  readonly status: () => StorageStatus | null;
  readonly failures: FailureList["list"];
  readonly cardIds: () => readonly string[];
  readonly isEditing: () => boolean;
  readonly editState: Editing["state"];
  readonly itemForElement: (selector: string) => Item | null;
  readonly flaggedIds: () => readonly string[];
  readonly emphasizedText: () => string;
  readonly lastPass: () => PassReport | null;
  readonly focusedBoxQuote: () => string | null;
  readonly focusedBoxText: () => string | null;
  readonly pickMode: () => boolean;
  readonly choices: {
    readonly armed: Choices<Element>["armedNames"];
    readonly refused: Choices<Element>["refused"];
    readonly arm: Choices<Element>["arm"];
    readonly isDocument: () => boolean;
    readonly counters: () => Choices<Element>["counters"];
    readonly paint: () => number;
  };
  readonly remount: Handle["remount"];
  readonly remountLog: () => readonly Remount[];
  readonly lastRemount: () => Remount | null;
  readonly replayNow: () => boolean;
  readonly startSync: Sync["start"];
  readonly teardown: () => void;
}

const GLOBAL = "__lahe";

const INJECT_COUNTERS: readonly (keyof InjectCounters)[] = [
  "remounts",
  "rootsRecreated",
  "handlersCleared",
  "mutationFallbacks",
  "bfcacheRestores",
  "historyHooks",
  "cspRefusals"
];

function withoutToken({ review, helper, frames, startsHidden, notes, documentPage, from, ...addresses }: BootConfig): Handle["config"] {
  const { aliases, pathAliases, spellings } = addresses;
  return { review, helper, frames, startsHidden, notes, documentPage, from, aliases, pathAliases, spellings };
}

export function handleOf(parts: Parts, statusLog: () => readonly StorageStatus[], teardown: () => void): Handle {
  const { thisPage, book, rail, comments, styleDesk, activity, injector, settledPage } = parts;
  return {
    booted: true,
    version: VERSION,
    review: parts.reviewId,
    replay: {
      counters: replayCounters,
      isSettling,
      noteSettling,
      quietPassPending,
      runPass,
      schedule,
      conflictIds,
      conflictFor,
      resolveConflict
    },
    protection: { counters: protectionCounters },
    reload: { stableBlocks, lastSteady, lastReloadRestore },
    config: withoutToken(parts.config),
    get page() {
      return thisPage.now();
    },
    store: parts.pageStore,
    allStore: parts.store,
    rail,
    comments,
    editing: parts.editing,
    choices: parts.choices,
    zoom: parts.zoom,
    styleSwitch: parts.styleSwitch,
    sync: parts.sync,
    exporter: parts.exporter,
    injector,
    loading: parts.loading,
    counters: parts.counters,
    askForStyle: styleDesk.ask,
    styleList: styleDesk.list,
    interactionBusy: activity.busyMs,
    sinceInteraction: activity.since,
    tab: () => parts.tab,
    editsTab: () => parts.editsTab,
    doneTab: () => parts.done,
    items: book.all,
    settled: settledPage.isSettled,
    changedBlocks: () => comments.highlights?.changedKeys() ?? [],
    statusLog,
    railState: parts.railState,
    present: (next) => {
      if (next !== undefined) rail.setPresenting(next);
      return rail.isPresenting();
    },
    merge: () => {
      merge(parts);
    },
    remount: injector.remount,
    teardown
  };
}

function liveCounters(handle: Handle): Readonly<Record<string, number>> {
  const counters: Record<string, number> = {};
  const live = (name: string, read: () => number): void => {
    Object.defineProperty(counters, name, { enumerable: true, get: read });
  };
  const { injector, counters: boot } = handle;
  live("replayPasses", () => replayCounters.passes);
  live("regionsWritten", () => replayCounters.regionsWritten);
  live("regionsSkippedProtected", () => replayCounters.regionsSkippedProtected);
  live("regionsLost", () => replayCounters.regionsLost);
  live("regionsSkippedIdentical", () => replayCounters.regionsSkippedEqual);
  live("regionsBlockedChanged", () => replayCounters.regionsConflicted);
  live("regionsEarlierRevision", () => replayCounters.regionsEarlierRevision);
  for (const name of INJECT_COUNTERS) live(name, () => injector.counters[name]);
  live("merges", () => boot.merges);
  live("revertChecks", () => boot.revertChecks);
  live("revertReopens", () => boot.revertReopens);
  live("marked", () => protectionCounters.marked);
  live("vetoes", () => protectionCounters.vetoes);
  live("snapshots", () => protectionCounters.snapshots);
  live("restores", () => protectionCounters.restores);
  live("restoreFailures", () => protectionCounters.restoreFailures);
  return counters;
}

function passReport(): PassReport | null {
  const pass = lastPass();
  return (
    pass && {
      reason: pass.reason,
      wrote: pass.wrote,
      conflicts: pass.conflicts,
      lost: pass.lost,
      results: pass.results.map(({ item, branch, wrote, reason }) => ({
        id: item.id,
        label: item.region.label || null,
        branch,
        wrote,
        reason
      }))
    }
  );
}

function wordsIn(input: HTMLElement | null): string | null {
  if (!input) return null;
  return "value" in input && typeof input.value === "string" ? input.value : input.textContent;
}

function publicHandle(handle: Handle, page: Document): PublicHandle {
  const { review, store, allStore, rail, comments, editing, choices, sync, injector } = handle;
  return {
    booted: true,
    version: handle.version,
    review,
    rootId: OVERLAY_ROOT_ID,
    handle,
    counters: liveCounters(handle),
    rail,
    exporter: handle.exporter,
    store: () => store,
    page: () => handle.page,
    items: () => store.read(review),
    itemById: (id) => store.readItem(review, id),
    allItems: () => allStore.read(review),
    merge: handle.merge,
    listenerCount: (group) => listeners.count(group),
    listenerGroups: () => listeners.groups(),
    style: () => handle.styleSwitch.info(),
    stylePanel: () => rail.stylePanelInfo(),
    present: handle.present,
    interactionBusy: handle.interactionBusy,
    sinceInteraction: handle.sinceInteraction,
    settled: handle.settled,
    status: () => rail.getStatusLine(),
    failures: () => rail.failures.list(),
    cardIds: () => rail.cardIds(),
    isEditing: () => editing.isEditing(),
    editState: () => editing.state(),
    itemForElement: (selector) => {
      const element = page.querySelector(selector);
      return element && editing.itemFor(element);
    },
    flaggedIds: conflictIds,
    emphasizedText: () => {
      const range = comments.highlights?.emphasisRange() ?? null;
      return range ? range.toString() : "";
    },
    lastPass: passReport,
    focusedBoxQuote: () => {
      const box = comments.focusedBox();
      return box && (box.item.context.quote || box.id);
    },
    focusedBoxText: () => wordsIn(comments.focusedBox()?.input ?? null),
    pickMode: () => comments.pickMode().active,
    choices: {
      armed: () => choices.armedNames(),
      refused: () => choices.refused(),
      arm: () => choices.arm(),
      isDocument: () => choices.isDocument(),
      counters: () => ({ ...choices.counters }),
      paint: () => paintChoices()
    },
    remount: handle.remount,
    remountLog: () => injector.log(),
    lastRemount: () => injector.last(),
    replayNow: () => schedule(REASON.MANUAL, { immediate: true }),
    startSync: () => sync.start(),
    teardown: handle.teardown
  };
}

function published(win: Window): object | null {
  const there: unknown = Reflect.get(win, GLOBAL);
  return typeof there === "object" ? there : null;
}

export function isPublished(win: Window): boolean {
  const there = published(win);
  return there !== null && "booted" in there && there.booted === true;
}

export function publish(win: Window, page: Document, handle: Handle): void {
  Reflect.set(win, GLOBAL, publicHandle(handle, page));
}

export function unpublish(win: Window, handle: Handle): void {
  const there = published(win);
  if (there !== null && "handle" in there && there.handle === handle) Reflect.deleteProperty(win, GLOBAL);
}
