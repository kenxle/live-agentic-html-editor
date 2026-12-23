/*
 * read-when: A record is called lost while the page is still drawing, or a real loss is said late.
 */

import type { PassClock } from "./pass-schedule.ts";

export interface Settling {
  open(): void;
  passEnded(): void;
  pageChanged(): void;
  noteSettling(ms?: number): number;
  isSettling(): boolean;
  owe(): void;
  onSettled(listener: () => void): () => void;
  cancel(): void;
}

type SettlingWindow =
  | { readonly state: "closed" }
  | { readonly state: "waiting for a pass"; readonly firstPassAt: number | null; readonly notBefore: number }
  | { readonly state: "running"; readonly firstPassAt: number; readonly endsAt: number };

export const SETTLE_MS = 2000;
export const SETTLE_AFTER_CHANGE_MS = 500;
export const SETTLE_MAX_MS = 10000;

const CLOSED: SettlingWindow = { state: "closed" };

export function createSettling(clock: PassClock, recheck: () => void): Settling {
  const listeners = new Set<() => void>();
  let current: SettlingWindow = CLOSED;
  let timer: number | null = null;
  let isOwed = false;

  const stopTimer = (): void => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };

  const end = (): void => {
    stopTimer();
    current = CLOSED;
    const isCheckOwed = isOwed;
    isOwed = false;
    if (isCheckOwed) recheck();
    const waiting = [...listeners];
    listeners.clear();
    for (const listener of waiting) listener();
  };

  const wait = (): void => {
    if (current.state !== "running") return;
    const left = current.endsAt - clock.now();
    if (left <= 0) end();
    else timer = clock.setTimeout(wait, left);
  };

  const run = (firstPassAt: number, endsAt: number): void => {
    stopTimer();
    current = { state: "running", firstPassAt, endsAt };
    timer = clock.setTimeout(wait, Math.max(0, endsAt - clock.now()));
  };

  return {
    open(): void {
      stopTimer();
      current = {
        state: "waiting for a pass",
        firstPassAt: current.state === "closed" ? null : current.firstPassAt,
        notBefore: current.state === "waiting for a pass" ? current.notBefore : -Infinity
      };
    },
    passEnded(): void {
      if (current.state !== "waiting for a pass") return;
      const now = clock.now();
      const firstPassAt = current.firstPassAt ?? now;
      run(firstPassAt, Math.max(current.notBefore, Math.min(now + SETTLE_MS, firstPassAt + SETTLE_MAX_MS)));
    },
    pageChanged(): void {
      if (current.state !== "running") return;
      const endsAt = Math.min(clock.now() + SETTLE_AFTER_CHANGE_MS, current.firstPassAt + SETTLE_MAX_MS);
      if (endsAt > current.endsAt) current = { ...current, endsAt };
    },
    noteSettling(ms: number = SETTLE_MS): number {
      const now = clock.now();
      if (ms <= 0) {
        if (current.state !== "closed") end();
        return now;
      }
      const until = now + ms;
      if (current.state === "closed") run(now, until);
      else if (current.state === "running") current = { ...current, endsAt: Math.max(current.endsAt, until) };
      else current = { ...current, notBefore: Math.max(current.notBefore, until) };
      return until;
    },
    isSettling(): boolean {
      return current.state !== "closed";
    },
    owe(): void {
      isOwed = true;
    },
    onSettled(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel(): void {
      stopTimer();
      current = CLOSED;
      isOwed = false;
      listeners.clear();
    }
  };
}
