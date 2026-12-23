/*
 * read-when: A toast stays too long, goes unseen, or shows twice.
 */

import { TOAST_GONE, TOAST_MAX } from "./rail-names.ts";
import type { ToastGoneReason } from "./rail-names.ts";
import type { ToastReport, ToastSpec } from "./rail-types.ts";

export const TOAST_MS = 10000;

export interface ToastClock {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
}
export interface Toast extends ToastSpec {
  readonly id: string;
  readonly key: string;
  readonly paused: boolean;
  readonly armed: boolean;
}
export interface ToastScreen {
  draw(shown: readonly Toast[], more: number): void;
  leave(id: string): void;
}
export interface ToastStack {
  show(spec: ToastSpec): string | null;
  dismiss(id: string, reason?: ToastGoneReason): boolean;
  open(id: string): boolean;
  hold(id: string, held: boolean): void;
  mount(screen: ToastScreen): void;
  unmount(): void;
  list(): readonly Toast[];
  report(): ToastReport;
  duration(ms?: number): number;
}

interface Standing {
  readonly toast: Toast;
  paused: boolean;
  timer: number | null;
}

function quietly(run: () => void): void {
  try {
    run();
  } catch {
    return;
  }
}

export function createToastStack(clock: ToastClock | null): ToastStack {
  let standing: Standing[] = [];
  const shownKeys = new Set<string>();
  let sequence = 0;
  let screen: ToastScreen | null = null;
  let lasts = TOAST_MS;

  function stop(entry: Standing): void {
    if (entry.timer !== null) clock?.clearTimeout(entry.timer);
    entry.timer = null;
  }

  function draw(): void {
    for (const entry of standing.slice(TOAST_MAX)) stop(entry);
    screen?.draw(
      standing.slice(0, TOAST_MAX).map((entry) => entry.toast),
      Math.max(0, standing.length - TOAST_MAX)
    );
  }

  function dismiss(id: string, reason: ToastGoneReason = TOAST_GONE.USER): boolean {
    const entry = standing.find((each) => each.toast.id === id);
    if (!entry) return false;
    stop(entry);
    standing = standing.filter((each) => each !== entry);
    quietly(() => entry.toast.onGone?.(reason));
    screen?.leave(id);
    draw();
    return true;
  }

  function arm(entry: Standing): void {
    stop(entry);
    const inSight = standing.indexOf(entry) < TOAST_MAX;
    if (entry.toast.sticky || entry.paused || !inSight || !clock) return;
    entry.timer = clock.setTimeout(() => {
      entry.timer = null;
      dismiss(entry.toast.id, TOAST_GONE.TIMEOUT);
    }, lasts);
  }

  return {
    show: (spec) => {
      sequence += 1;
      const id = "toast-" + String(sequence);
      const key = spec.key || id;
      if (shownKeys.has(key)) return null;
      shownKeys.add(key);
      const entry: Standing = {
        paused: false,
        timer: null,
        toast: {
          ...spec,
          id,
          key,
          get paused() {
            return entry.paused;
          },
          get armed() {
            return entry.timer !== null;
          }
        }
      };
      standing.unshift(entry);
      draw();
      return id;
    },
    dismiss,
    open: (id) => {
      const entry = standing.find((each) => each.toast.id === id);
      if (!entry) return false;
      dismiss(id);
      quietly(() => entry.toast.onOpen?.());
      return true;
    },
    hold: (id, held) => {
      const entry = standing.find((each) => each.toast.id === id);
      if (!entry) return;
      entry.paused = held;
      if (held) stop(entry);
      else arm(entry);
    },
    mount: (next) => {
      screen = next;
      for (const entry of standing) entry.paused = false;
      draw();
    },
    unmount: () => {
      for (const entry of standing) stop(entry);
      screen = null;
    },
    list: () => standing.map((entry) => entry.toast),
    report: () => ({
      count: standing.length,
      more: Math.max(0, standing.length - TOAST_MAX),
      toasts: standing.map((entry) => ({ id: entry.toast.id, key: entry.toast.key }))
    }),
    duration: (ms) => {
      if (ms !== undefined && ms > 0) lasts = ms;
      return lasts;
    }
  };
}
