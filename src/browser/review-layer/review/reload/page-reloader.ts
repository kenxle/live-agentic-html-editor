/*
 * read-when: Changing when a rebuilt page reloads.
 */

import type { RailState } from "../../rail/rail-types.ts";
import { blockCandidates } from "./block-scan.ts";
import type { PageBlock, PathElement, ScanDocument } from "./block-scan.ts";
import { saveBlockSnapshot } from "./changed-blocks.ts";
import { createPageVersion } from "./page-version.ts";
import type { VersionPage } from "./page-version.ts";
import { saveRailForReload } from "./rail-marker.ts";
import { saveViewportForReload } from "./reading-place.ts";
import type { PlacedElement, ScrollingWindow } from "./reading-place.ts";

export const RELOAD_DEBOUNCE_MS = 1500;
export const RELOAD_NOTICE_MS = 250;

export interface ReloadingWindow<E extends PlacedElement> extends Omit<ScrollingWindow<E>, "document"> {
  readonly document?:
    | (ScanDocument<E> & NonNullable<VersionPage["document"]> & { readonly readyState?: string | undefined })
    | undefined;
  readonly location?:
    | { readonly href: string; readonly pathname: string; readonly hash: string; reload?(): void }
    | undefined;
  readonly performance?: VersionPage["performance"];
}

export interface ReloaderOptions<E extends PlacedElement & PathElement = Element> {
  readonly review: string;
  readonly window: ReloadingWindow<E> | null;
  readonly isBusy: () => boolean;
  readonly onPageChanged: () => void;
  readonly onPutOff: () => void;
  readonly railState: (() => RailState) | null;
  readonly debounceMs?: number | undefined;
  readonly noticeMs?: number | undefined;
}

export interface ReloaderReport {
  readonly targetMtime: string | null;
  readonly reloadPending: boolean;
  readonly reloadsFired: number;
  readonly reloadChecks: number;
}

export interface PageReloader {
  noteTargetMtime(value: unknown): boolean;
  report(): ReloaderReport;
  stop(): void;
}

function attempt(run: () => void): void {
  try {
    run();
  } catch {
    return;
  }
}

export function createPageReloader<E extends PlacedElement & PathElement = Element>(
  options: ReloaderOptions<E>
): PageReloader {
  const { review, window: win, isBusy, onPageChanged, onPutOff, railState } = options;
  const debounceMs = options.debounceMs ?? RELOAD_DEBOUNCE_MS;
  const noticeMs = options.noticeMs ?? RELOAD_NOTICE_MS;
  const version = createPageVersion(win);
  let pending = false;
  let waiting: ReturnType<typeof setTimeout> | null = null;
  let notice: ReturnType<typeof setTimeout> | null = null;
  let fired = 0;
  let checks = 0;

  function clearWait(): void {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
  }

  function arm(delayMs: number): void {
    clearWait();
    waiting = setTimeout(decide, delayMs);
  }

  function busy(): boolean {
    try {
      return isBusy();
    } catch {
      return true;
    }
  }

  function decide(): void {
    waiting = null;
    checks += 1;
    if (busy()) return;
    pending = false;
    attempt(onPageChanged);
    notice = setTimeout(leave, noticeMs);
  }

  function leave(): void {
    notice = null;
    if (busy()) {
      pending = true;
      attempt(onPutOff);
      return;
    }
    fired += 1;
    if (!win?.location?.reload) return;
    let blocks: readonly PageBlock<E>[] = [];
    attempt(() => {
      blocks = blockCandidates(win.document);
    });
    attempt(() => saveViewportForReload(win, review, blocks));
    attempt(() => saveBlockSnapshot(win, review, blocks));
    if (railState) attempt(() => saveRailForReload(win, review, railState()));
    version.leaving();
    win.location.reload();
  }

  return {
    noteTargetMtime(value) {
      const seen = version.see(value);
      if (seen === "newer") {
        pending = true;
        arm(debounceMs);
        return true;
      }
      if (seen === "same" && typeof value === "string" && value !== "" && pending && waiting === null) arm(0);
      return false;
    },
    report: () => ({
      targetMtime: version.current(),
      reloadPending: pending,
      reloadsFired: fired,
      reloadChecks: checks
    }),
    stop() {
      clearWait();
      if (notice !== null) clearTimeout(notice);
      notice = null;
    }
  };
}
