/*
 * read-when: Lahe does not come back after the page changed, or comes back too often.
 */

import { pageFrom, pageKeyFor } from "../../../domain/page-identity.ts";
import type { PageLocation } from "../../../domain/page-identity.ts";
import { GROUP, shared } from "../listeners.ts";
import type { ListenerGroup, ListenerRegistry, ListenerTarget } from "../listeners.ts";
import { MORPH_EVENTS } from "../protection/morph-frameworks.ts";
import { REASON, schedule } from "../review/replay.ts";
import { hookRoutes } from "./route-hooks.ts";
import type { RouteHistory } from "./route-hooks.ts";

export type RemountReason =
  | "turbo:load"
  | "popstate"
  | "pageshow-persisted"
  | "mutation"
  | "history:pushState"
  | "history:replaceState"
  | (string & Record<never, never>);
export interface Remount {
  readonly reason: RemountReason;
  readonly at: number;
  readonly persisted: boolean;
  readonly rootWasMissing: boolean;
  readonly rootRecreated: boolean;
  readonly handlersCleared: number;
  readonly replayScheduled: boolean;
}
export interface InjectCounters {
  remounts: number;
  rootsRecreated: number;
  handlersCleared: number;
  mutationFallbacks: number;
  bfcacheRestores: number;
  historyHooks: number;
  cspRefusals: number;
}
export const CLEARED_GROUPS: readonly ListenerGroup[] = [GROUP.DOCUMENT, GROUP.NAVIGATION, GROUP.COMMENTS, GROUP.EDITING];
export interface Injector {
  readonly counters: InjectCounters;
  start: () => void;
  remount: (reason?: RemountReason) => Remount;
  teardown: () => void;
  watchForCspRefusal: (options: { readonly helperOrigin?: string | null }) => void;
  log: () => readonly Remount[];
  last: () => Remount | null;
}
export interface InjectEvent {
  readonly type: string;
  readonly persisted?: boolean;
  readonly effectiveDirective?: string;
  readonly violatedDirective?: string;
  readonly blockedURI?: string;
}
export interface InjectDocument extends ListenerTarget<InjectEvent> {
  readonly documentElement: object;
}
export interface InjectWindow extends ListenerTarget<InjectEvent> {
  readonly location: PageLocation;
  readonly history: RouteHistory;
  readonly MutationObserver?: new (changed: () => void) => {
    observe(target: object, options: { readonly childList: boolean; readonly subtree: boolean }): void;
    disconnect(): void;
  };
}
export interface InjectOptions {
  readonly document: InjectDocument;
  readonly window: InjectWindow;
  readonly registry?: ListenerRegistry;
  readonly isHostOnPage: () => boolean;
  readonly isHostWaiting: () => boolean;
  readonly ensureRoot: () => boolean;
  readonly rebind: () => void;
  readonly merge: () => void;
  readonly onRemount?: ((remount: Remount) => void) | null;
}

const LOG_LIMIT = 50;

export function install(options: InjectOptions): Injector {
  const { document: doc, window: win, isHostOnPage, isHostWaiting, ensureRoot, rebind, merge, onRemount } = options;
  const registry = options.registry ?? shared;
  const counters: InjectCounters = {
    remounts: 0,
    rootsRecreated: 0,
    handlersCleared: 0,
    mutationFallbacks: 0,
    bfcacheRestores: 0,
    historyHooks: 0,
    cspRefusals: 0
  };
  const log: Remount[] = [];
  let stopWatching: (() => void) | null = null;
  let pageKey = "";

  function keyNow(): string {
    return pageKeyFor(pageFrom(win.location));
  }

  function isHostMissing(): boolean {
    return !isHostOnPage() && !isHostWaiting();
  }

  function clear(): number {
    return CLEARED_GROUPS.reduce((cleared, group) => cleared + registry.offGroup(group), 0);
  }

  function remount(reason: RemountReason = "manual"): Remount {
    const rootWasMissing = !isHostOnPage();
    pageKey = keyNow();
    const handlersCleared = clear();
    counters.handlersCleared += handlersCleared;
    const rootRecreated = rootWasMissing && ensureRoot();
    if (rootRecreated) counters.rootsRecreated += 1;
    rebind();
    listen();
    merge();
    const detail: Remount = {
      reason,
      at: Date.now(),
      persisted: reason === "pageshow-persisted",
      rootWasMissing,
      rootRecreated,
      handlersCleared,
      replayScheduled: schedule(REASON.REMOUNT)
    };
    counters.remounts += 1;
    log.push(detail);
    if (log.length > LOG_LIMIT) log.shift();
    onRemount?.(detail);
    return detail;
  }

  function listen(): void {
    const onDocument = (name: string): void => {
      registry.on(doc, name, () => { remount(name); }, false, GROUP.NAVIGATION);
    };
    for (const name of MORPH_EVENTS) onDocument(name);
    onDocument("turbo:load");
    registry.on(win, "popstate", () => { remount("popstate"); }, false, GROUP.NAVIGATION);
    registry.on(
      win,
      "pageshow",
      (event: InjectEvent) => {
        if (event.persisted !== true) return;
        counters.bfcacheRestores += 1;
        remount("pageshow-persisted");
      },
      false,
      GROUP.NAVIGATION
    );
  }

  function watchPage(): () => void {
    const observerType = win.MutationObserver;
    if (!observerType) return () => undefined;
    const observer = new observerType(() => {
      if (!isHostMissing()) return;
      counters.mutationFallbacks += 1;
      remount("mutation");
    });
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    return () => { observer.disconnect(); };
  }

  function start(): void {
    if (stopWatching) return;
    pageKey = keyNow();
    listen();
    const unwatch = watchPage();
    const unhook = hookRoutes(win.history, (call) => {
      counters.historyHooks += 1;
      if (isHostMissing() || keyNow() !== pageKey) remount(`history:${call}`);
    });
    stopWatching = () => {
      unwatch();
      unhook();
    };
  }

  function teardown(): void {
    stopWatching?.();
    stopWatching = null;
    clear();
    registry.offGroup(GROUP.NETWORK);
  }

  function watchForCspRefusal({ helperOrigin }: { readonly helperOrigin?: string | null }): void {
    registry.on(
      doc,
      "securitypolicyviolation",
      (event: InjectEvent) => {
        const directive = event.effectiveDirective ?? event.violatedDirective ?? "";
        if (!directive.startsWith("connect-src")) return;
        const blocked = event.blockedURI ?? "";
        if (blocked !== "" && helperOrigin && !blocked.startsWith(helperOrigin)) return;
        counters.cspRefusals += 1;
      },
      false,
      GROUP.NETWORK
    );
  }

  return {
    counters,
    start,
    remount,
    teardown,
    watchForCspRefusal,
    log: () => [...log],
    last: () => log[log.length - 1] ?? null
  };
}
