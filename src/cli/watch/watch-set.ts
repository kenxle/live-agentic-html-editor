/*
 * read-when: Changing which sessions a monitor watches, or when it drops one because it closed or changed hands.
 */

import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { noteHandOver } from "../../server/sessions/handed-over.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";
import { monitorHolds } from "../../server/sessions/monitor-holder.ts";
import type { RanFor } from "../../server/sessions/monitor-holder.ts";
import { whyOf } from "../../server/store/found-file.ts";

export interface Watched {
  readonly id: string;
  readonly handoffRev: number;
}
export type Ending = "closed" | "taken_over" | "gone";
export interface Dropped {
  readonly one: Watched;
  readonly why: Ending;
}
export interface Unsure {
  readonly one: Watched;
  readonly why: string;
}
export type Left =
  | { readonly state: "watching"; readonly dropped: readonly Dropped[]; readonly unsure: readonly Unsure[] }
  | { readonly state: "over"; readonly last: Dropped };

export interface Rival {
  readonly one: Watched;
  readonly pid: number;
}
export interface Beat {
  readonly isWritten: boolean;
  readonly rival: Rival | null;
}

export type WatchStore = Pick<SessionStore, "read" | "readMonitor" | "writeMonitor" | "clearMonitor" | "readHandedOver">;

export interface WatchSet {
  all(): readonly Watched[];
  prune(): Left;
  add(more: readonly Watched[]): void;
  beat(): Beat;
  duplicate(): Rival | null;
  handOver(): void;
  leave(): void;
}

export interface WatchSetOptions {
  readonly dir: string;
  readonly store: WatchStore;
  readonly first: readonly Watched[];
  readonly pid: number;
  readonly nowMs: () => number;
  readonly codexThread?: string | undefined;
  readonly ranFor?: RanFor | undefined;
}

export function endingOf(store: Pick<SessionStore, "read">, one: Watched): Ending | null {
  const session = store.read(one.id);
  if (session === null) return "gone";
  if (session.closed_at) return "closed";
  return handoffRev(session) === one.handoffRev ? null : "taken_over";
}

export function createWatchSet(options: WatchSetOptions): WatchSet {
  const { dir, store, pid, nowMs } = options;
  let watched = options.first;

  function rivalOn(one: Watched, beat = store.readMonitor(one.id)): Rival | null {
    const rival = monitorHolds(beat, one.handoffRev, pid, { nowMs: nowMs(), ranFor: options.ranFor });
    return rival === null ? null : { one, pid: rival };
  }

  function clear(one: Watched): void {
    try {
      store.clearMonitor(one.id, { pid });
    } catch {
      return;
    }
  }

  function beatOn(one: Watched): Beat {
    const primary = watched[0]?.id;
    const beat = store.readMonitor(one.id);
    const rival = rivalOn(one, beat);
    if ((beat?.handoff_rev ?? 0) > one.handoffRev || rival !== null) return { isWritten: true, rival };
    try {
      store.writeMonitor(one.id, { pid, handoff_rev: one.handoffRev, primary, codex_thread: options.codexThread });
      return { isWritten: true, rival: null };
    } catch {
      return { isWritten: false, rival: null };
    }
  }

  function leave(): void {
    watched.forEach(clear);
  }

  return {
    all: () => watched,
    beat() {
      const beats = watched.map(beatOn);
      return { isWritten: beats.every((beat) => beat.isWritten), rival: beats.find((beat) => beat.rival !== null)?.rival ?? null };
    },
    leave,
    prune() {
      const dropped: Dropped[] = [];
      const unsure: Unsure[] = [];
      watched = watched.filter((one) => {
        try {
          const why = endingOf(store, one);
          if (why === null) return true;
          dropped.push({ one, why });
          return false;
        } catch (error) {
          unsure.push({ one, why: whyOf(error) });
          return true;
        }
      });
      for (const { one } of dropped) clear(one);
      const last = dropped.at(-1);
      return watched.length === 0 && last !== undefined ? { state: "over", last } : { state: "watching", dropped, unsure };
    },
    add(more) {
      for (const one of more) {
        if (watched.some((other) => other.id === one.id && other.handoffRev === one.handoffRev)) continue;
        try {
          if (endingOf(store, one) !== null || rivalOn(one) !== null) continue;
        } catch {
          continue;
        }
        watched.filter((other) => other.id === one.id).forEach(clear);
        watched = [...watched.filter((other) => other.id !== one.id), { id: one.id, handoffRev: one.handoffRev }];
      }
    },
    duplicate() {
      for (const one of watched) {
        const rival = rivalOn(one);
        if (rival !== null) return rival;
      }
      return null;
    },
    handOver() {
      for (const one of watched) {
        if ((store.readHandedOver(one.id)?.handoff_rev ?? 0) > one.handoffRev) continue;
        try {
          noteHandOver(dir, one.id, one.handoffRev, nowMs());
        } catch {
          continue;
        }
      }
      leave();
    }
  };
}
