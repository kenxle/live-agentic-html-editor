/*
 * read-when: Changing what the menu bar's summary answer counts, or when its count is wrong.
 */

import fs from "node:fs";
import { performance } from "node:perf_hooks";
import type { MenuSections, MenuSummary } from "../../contract/menu-summary.ts";
import { CATALOG } from "../../contract/library.ts";
import { SUMMARY_VERSION } from "../../contract/protocol.ts";
import type { FoldedRows, SummaryPart } from "../library/listed-parts.ts";
import { whyOf } from "../store/found-file.ts";
import { catalogPath } from "../library/store.ts";
import type { Reviews } from "../store/reviews.ts";
import { createCutoff } from "./cutoff.ts";
import { createKeptParts, FULL_PASS_BEATS } from "./kept-parts.ts";
import type { PartReader } from "./kept-parts.ts";
import { createKeptSessions } from "./kept-sessions.ts";
import type { SessionReader } from "./kept-sessions.ts";
import { createReplyWatch } from "./reply-watch.ts";
import { factsOf, sectionsOf } from "./sections.ts";
import type { MenuRowFacts, Windows } from "./sections.ts";
import { createUnreadReplies } from "./unread.ts";

export { SUMMARY_VERSION } from "../../contract/protocol.ts";

export const BUDGET_MS = 30;

export interface Summary {
  read(): MenuSummary;
  touched(reviewId: string): void;
  warm(): Promise<boolean>;
  stop(): void;
  pendingCount(): number;
  lastRebuilt(): readonly string[];
  readonly FULL_PASS_BEATS: number;
}

export interface SummaryReader extends PartReader, SessionReader {
  foldParts(parts: readonly SummaryPart[]): FoldedRows<SummaryPart>;
}

export interface SummaryOptions {
  readonly dir: string;
  readonly reader: SummaryReader;
  readonly reviews: Pick<Reviews, "openWindowReviews" | "holderOf">;
  readonly version: string;
  readonly startedAt: string;
  readonly libraryUrl: () => string;
  readonly alwaysOn?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly foldReplies?: ((reviewId: string) => unknown) | undefined;
  readonly budgetMs?: number | undefined;
  readonly workClock?: (() => number) | undefined;
  readonly schedule?: ((run: () => void) => unknown) | undefined;
}

function catalogKeyOf(file: string): string {
  try {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat === undefined ? "-" : String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino);
  } catch {
    return "-";
  }
}

export function createSummary(options: SummaryOptions): Summary {
  const { dir, reader, reviews, libraryUrl } = options;
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? (() => undefined);
  const budgetMs = options.budgetMs ?? BUDGET_MS;
  const workClock = options.workClock ?? (() => performance.now());
  const schedule = options.schedule ?? ((run: () => void) => setImmediate(run));
  const cutoff = createCutoff({ dir, log });
  const replies =
    options.foldReplies === undefined ? null : createReplyWatch({ dir, foldReplies: options.foldReplies, log });
  const kept = createKeptParts({
    dir,
    reader,
    unread: createUnreadReplies({ dir, now }),
    log,
    forgotten: (reviewId) => replies?.forget(reviewId)
  });
  const sessions = createKeptSessions({ dir, reader });
  const catalogFile = catalogPath(dir);
  const rowsBySession = new Map<string, readonly MenuRowFacts[]>();
  const stale = new Set<string>();
  const unnamed = new Set<string>();
  let sessionNames: Readonly<Partial<Record<string, string>>> = {};
  let catalogKey: string | null = null;
  let sections: MenuSections | null = null;
  let sectionsWindows = "";
  let lastBeatMs: number | null = null;
  let lastRebuilt: readonly string[] = [];
  let draining: Promise<boolean> | null = null;
  let stopped = false;

  function work(deadline: number, nowMs: number): boolean {
    for (;;) {
      sessions.step(nowMs);
      const more = kept.work(() => true) || sessions.queued();
      if (!more || workClock() >= deadline) return more;
    }
  }

  function drain(): Promise<boolean> {
    draining ??= new Promise((resolve) => {
      const finish = (done: boolean): void => {
        draining = null;
        resolve(done);
      };
      const step = (): void => {
        if (stopped) {
          finish(false);
          return;
        }
        try {
          if (work(workClock() + budgetMs, now())) schedule(step);
          else finish(true);
        } catch (error) {
          log("summary: the background look at reviews stopped: " + whyOf(error));
          finish(false);
        }
      };
      schedule(step);
    });
    return draining;
  }

  function beat(sinceMs: number): void {
    kept.beat(sinceMs);
    sessions.beat();
  }

  function foldRows(full: boolean): boolean {
    for (const session of kept.changedSessions()) stale.add(session);
    if (full) for (const session of unnamed) stale.add(session);
    const key = catalogKeyOf(catalogFile);
    const everything = key !== catalogKey;
    if (!everything && stale.size === 0) return false;
    const parts = [...kept.all()].filter(
      (part) => !part.info.retired && (everything || stale.has(part.info.sessionId))
    );
    const folded = reader.foldParts(parts);
    if (everything) {
      rowsBySession.clear();
      unnamed.clear();
    }
    for (const session of stale) {
      rowsBySession.delete(session);
      unnamed.delete(session);
    }
    for (const session of folded.sessions) {
      rowsBySession.set(session.id, session.rows.map(factsOf));
      if (folded.notice !== null) unnamed.add(session.id);
    }
    sessionNames = folded.sessionNames;
    catalogKey = key;
    stale.clear();
    return true;
  }

  function windows(): Windows {
    return new Map(
      reviews
        .openWindowReviews()
        .map((id) => [id, { focused: reviews.holderOf(id)?.quiet !== true }] as const)
    );
  }

  function read(): MenuSummary {
    const deadline = workClock() + budgetMs;
    const nowMs = now();
    const full = lastBeatMs === null || nowMs - lastBeatMs >= CATALOG.POLL_MS || nowMs < lastBeatMs;
    kept.rebuilt();
    if (full) {
      beat(cutoff.at(nowMs));
      lastBeatMs = nowMs;
    }
    let more = work(deadline, nowMs);
    const folded = replies?.fold(kept.ready(), () => workClock() >= deadline) ?? [];
    for (const id of folded) kept.touched(id);
    if (folded.length > 0) more = work(deadline, nowMs);
    lastRebuilt = kept.rebuilt();
    const rowsChanged = foldRows(full);
    const held = windows();
    const windowsKey = [...held].map(([id, one]) => id + (one.focused ? "+" : "-")).sort().join(",");
    const sessionsChanged = sessions.changed();
    if (sections === null || rowsChanged || sessionsChanged || full || windowsKey !== sectionsWindows) {
      sections = sectionsOf([...rowsBySession.values()].flat(), held, sessions.all(), sessionNames, nowMs);
      sectionsWindows = windowsKey;
    }
    const stillReading = kept.left() > 0 || kept.behind() || sessions.behind();
    if (more) void drain();
    return {
      summary_version: SUMMARY_VERSION,
      generated_at: new Date(nowMs).toISOString(),
      still_reading: stillReading,
      helper: { version: options.version, started_at: options.startedAt, always_on: options.alwaysOn === true },
      ...sections,
      library_url: libraryUrl()
    };
  }

  return {
    read,
    touched(reviewId) {
      kept.touched(reviewId);
    },
    warm() {
      if (draining !== null) return draining;
      if (lastBeatMs !== null || stopped) return Promise.resolve(false);
      const since = cutoff.held();
      if (since === null) return Promise.resolve(false);
      try {
        beat(since);
      } catch (error) {
        log("summary: the background look at reviews did not start: " + whyOf(error));
        return Promise.resolve(false);
      }
      return drain();
    },
    stop() {
      stopped = true;
    },
    pendingCount: () => kept.left(),
    lastRebuilt: () => [...lastRebuilt],
    FULL_PASS_BEATS
  };
}
