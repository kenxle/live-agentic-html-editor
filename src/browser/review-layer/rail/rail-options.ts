/*
 * read-when: Making a rail, or giving a test of it a clock, a clipboard or a storage of its own.
 */

import type { Highlights } from "../protection/highlight.ts";
import type { StoragePort } from "../storage/browser-storage.ts";
import type { ActiveFilter } from "../storage/preferences.ts";
import type { Store } from "../storage/store.ts";
import type { ClipboardPort, CopyResult } from "./clipboard.ts";
import type { TabName } from "./rail-names.ts";
import type { RailReport } from "./rail-report.ts";
import type { PillWait, TickClock } from "./rail-status.ts";
import type { Rail } from "./rail-types.ts";
import type { AgentLine, BannerView, StatusView } from "./status-words.ts";
import type { ToastClock } from "./toast-stack.ts";

export type RailStore = Pick<
  Store,
  | "readItem"
  | "pendingEvents"
  | "isHeld"
  | "setHeld"
  | "readUiPreferences"
  | "writeUiPreferences"
  | "readSendKey"
  | "writeSendKey"
  | "readChips"
  | "writeChips"
>;
export interface RailOptions {
  readonly document?: Document | null;
  readonly store?: RailStore | null;
  readonly reviewId?: string | null;
  readonly highlights?: Pick<Highlights, "surface" | "pageScheme" | "refreshScheme" | "setHidden">;
  readonly present?: boolean;
  readonly now?: () => number;
  readonly timers?: TickClock | null;
  readonly clipboard?: ClipboardPort | null;
  readonly sessionStorage?: StoragePort | null;
}
export interface RailForTests {
  currentFilter(): ActiveFilter;
  filterPopoverIsOpen(tab: TabName): boolean;
  setSearch(tab: TabName | "edits", text: string | null): string;
  searchFor(tab: TabName): string;
  agentLine(): AgentLine | null;
  statusLine(): StatusView;
  statusText(): string | null;
  waitBanner(): BannerView;
  pillWait(): PillWait;
  copyHandoff(): Promise<CopyResult>;
  heldCount(): number;
  pillNewCount(): number;
  width(): number | null;
  setWidth(width: number | null, options?: { readonly persist?: boolean }): number | null;
  railAllowance(): number;
  focusGrip(): boolean;
  toastDuration(ms?: number): number;
  menuIsOpen(): boolean;
  openMenu(): void;
  closeMenu(): void;
  openStylePanel(): boolean;
  clickStyleAsk(): true | null;
  dismissRefusal(): boolean;
}
export type BuiltRail = Rail & RailReport & RailForTests;

export function tickClock(view: Window | null): TickClock | null {
  return (
    view && {
      setInterval: (run, ms) => view.setInterval(run, ms),
      clearInterval: (timer) => {
        if (typeof timer === "number") view.clearInterval(timer);
      }
    }
  );
}

export function toastClock(view: Window | null): ToastClock | null {
  return (
    view && {
      setTimeout: (run, ms) => view.setTimeout(run, ms),
      clearTimeout: (timer) => {
        view.clearTimeout(timer);
      }
    }
  );
}

export function sessionOf(view: Window | null): StoragePort | null {
  try {
    return view?.sessionStorage ?? null;
  } catch {
    return null;
  }
}
