/*
 * read-when: A page or a test swaps its timers and a replay pass does not come, or a timer keeps a unit test alive.
 */

import type { PassClock } from "./pass-schedule.ts";

function letProcessEnd(timer: unknown): void {
  if (typeof timer !== "object" || timer === null || !("unref" in timer)) return;
  if (typeof timer.unref === "function") Reflect.apply(timer.unref, timer, []);
}

export const pageClock: PassClock = {
  now: () => performance.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (timer) => {
    clearTimeout(timer);
  },
  get requestAnimationFrame() {
    return "requestAnimationFrame" in globalThis ? (run: () => void) => requestAnimationFrame(run) : null;
  },
  cancelAnimationFrame: (frame) => {
    cancelAnimationFrame(frame);
  }
};

export const quietClock: PassClock = {
  now: () => performance.now(),
  setTimeout: (run, ms) => {
    const timer = setTimeout(run, ms);
    letProcessEnd(timer);
    return timer;
  },
  clearTimeout: (timer) => {
    clearTimeout(timer);
  },
  requestAnimationFrame: null,
  cancelAnimationFrame: () => undefined
};
