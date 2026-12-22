/*
 * read-when: Replay runs too often, too late, or twice.
 */

export interface PassClock {
  now(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
  readonly requestAnimationFrame: ((run: () => void) => number) | null;
  cancelAnimationFrame(frame: number): void;
}
export interface PassSchedule {
  request(rested: boolean): void;
  ran(startedAt: number, endedAt: number): void;
  restLeft(): number;
  cancel(): void;
}

export const FRAME_FALLBACK_MS = 50;
export const REST_FACTOR = 4;
export const REST_MAX_MS = 2000;

export function createPassSchedule(clock: PassClock, run: () => void): PassSchedule {
  let waiting: { readonly isResting: boolean; readonly timer: number; readonly frame: number | null } | null = null;
  let restsUntil = -Infinity;

  const cancel = (): void => {
    if (!waiting) return;
    if (waiting.frame !== null) clock.cancelAnimationFrame(waiting.frame);
    clock.clearTimeout(waiting.timer);
    waiting = null;
  };

  const runNow = (): void => {
    cancel();
    run();
  };

  const waitForFrame = (): void => {
    const frame = clock.requestAnimationFrame?.(runNow) ?? null;
    waiting = { isResting: false, frame, timer: clock.setTimeout(runNow, frame === null ? 0 : FRAME_FALLBACK_MS) };
  };

  const restLeft = (): number => Math.max(0, restsUntil - clock.now());

  return {
    request(rested: boolean): void {
      if (waiting && (rested || !waiting.isResting)) return;
      cancel();
      const rest = rested ? restLeft() : 0;
      if (rest === 0) waitForFrame();
      else waiting = { isResting: true, frame: null, timer: clock.setTimeout(waitForFrame, rest) };
    },
    ran(startedAt: number, endedAt: number): void {
      restsUntil = endedAt + Math.min(REST_FACTOR * (endedAt - startedAt), REST_MAX_MS);
    },
    restLeft,
    cancel
  };
}
