/*
 * read-when: A test counts what painting does to the highlight registry, or moves the clock of a passing mark.
 */

import type { MarkClock } from "../../../../../src/browser/review-layer/protection/passing-marks.ts";

export interface SetCalls {
  add: number;
  delete: number;
  clear: number;
}

export class FakeSet extends Set<string> {
  private readonly calls: SetCalls;

  constructor(calls: SetCalls) {
    super();
    this.calls = calls;
  }

  override add(range: string): this {
    this.calls.add += 1;
    return super.add(range);
  }

  override delete(range: string): boolean {
    this.calls.delete += 1;
    return super.delete(range);
  }

  override clear(): void {
    this.calls.clear += 1;
    super.clear();
  }
}

export interface FakeRegistry {
  readonly registry: Map<string, FakeSet | Set<string>>;
  readonly calls: SetCalls;
  makeSet(): FakeSet;
  textsUnder(name: string): readonly string[];
}

export function fakeRegistry(): FakeRegistry {
  const registry = new Map<string, FakeSet | Set<string>>();
  const calls: SetCalls = { add: 0, delete: 0, clear: 0 };
  return {
    registry,
    calls,
    makeSet: () => new FakeSet(calls),
    textsUnder: (name) => [...(registry.get(name) ?? [])].sort()
  };
}

interface Due {
  readonly at: number;
  readonly run: () => void;
}

export interface FakeClock extends MarkClock {
  now(): number;
  frame(): void;
  advance(ms: number): void;
  readonly waiting: { readonly timers: number; readonly frames: number };
  readonly asked: { readonly timers: number; readonly frames: number };
}

export function fakeClock(): FakeClock {
  const timers = new Map<number, Due>();
  const frames = new Map<number, () => void>();
  const asked = { timers: 0, frames: 0 };
  let now = 0;
  let next = 0;
  return {
    now: () => now,
    setTimeout: (run, ms) => {
      asked.timers += 1;
      next += 1;
      timers.set(next, { at: now + ms, run });
      return next;
    },
    clearTimeout: (timer) => {
      timers.delete(timer);
    },
    requestAnimationFrame: (run) => {
      asked.frames += 1;
      next += 1;
      frames.set(next, run);
      return next;
    },
    cancelAnimationFrame: (frame) => {
      frames.delete(frame);
    },
    frame: () => {
      const due = [...frames.values()];
      frames.clear();
      for (const run of due) run();
    },
    advance: (ms) => {
      const end = now + ms;
      for (;;) {
        const [soonest] = [...timers].filter(([, due]) => due.at <= end).sort(([, a], [, b]) => a.at - b.at);
        if (!soonest) break;
        const [timer, due] = soonest;
        timers.delete(timer);
        now = due.at;
        due.run();
      }
      now = end;
    },
    get waiting() {
      return { timers: timers.size, frames: frames.size };
    },
    asked
  };
}
