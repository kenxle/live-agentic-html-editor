/*
 * read-when: Changing how the server notices that it stood still itself, or what it forgives afterwards.
 */

export const STALL_TICK_MS = 5000;
export const STALL_LATE_MS = 2000;

export interface StallClockOptions {
  readonly onStall: (lateMs: number) => void;
  readonly now?: (() => number) | undefined;
}

export interface StallClock {
  start(): void;
  tick(): void;
  look(): void;
  stop(): void;
}

export function createStallClock(options: StallClockOptions): StallClock {
  const now = options.now ?? ((): number => Date.now());
  let last = now();
  let timer: NodeJS.Timeout | null = null;

  function tick(): void {
    const at = now();
    const late = at - last - STALL_TICK_MS;
    last = at;
    if (late >= STALL_LATE_MS) options.onStall(late);
  }

  function look(): void {
    if (timer !== null && now() - last - STALL_TICK_MS >= STALL_LATE_MS) tick();
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  return {
    start() {
      stop();
      last = now();
      timer = setInterval(tick, STALL_TICK_MS).unref();
    },
    tick,
    look,
    stop
  };
}
