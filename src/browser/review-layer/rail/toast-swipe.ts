/*
 * read-when: A swipe dismisses a toast too easily, or not at all.
 */

export const TOAST_SWIPE_SLOP = 6;
export const TOAST_SWIPE_FRACTION = 0.4;
export const TOAST_SWIPE_MAX_PX = 120;
export const TOAST_FLING_MIN_PX = 24;
export const TOAST_FLING_SPEED = 0.5;
export const SWIPE_VELOCITY_WINDOW_MS = 12;

export interface SwipeSampler {
  lastX: number;
  lastAt: number;
  velocity: number;
}

export interface SwipeGesture {
  readonly dx: number;
  readonly velocity: number;
  readonly width: number;
}

export function sampleSwipeVelocity(sampler: SwipeSampler, x: number, at: number): number {
  const since = at - sampler.lastAt;
  if (!(since >= SWIPE_VELOCITY_WINDOW_MS)) return sampler.velocity;
  sampler.velocity = (x - sampler.lastX) / since;
  sampler.lastX = x;
  sampler.lastAt = at;
  return sampler.velocity;
}

export function toastSwipeThreshold(width: number): number {
  const wide = width > 0 ? width : 0;
  return Math.max(TOAST_SWIPE_SLOP, Math.min(TOAST_SWIPE_MAX_PX, wide * TOAST_SWIPE_FRACTION));
}

export function shouldDismissSwipe(gesture: SwipeGesture): boolean {
  const { dx, velocity, width } = gesture;
  if (dx <= TOAST_SWIPE_SLOP) return false;
  if (dx >= toastSwipeThreshold(width)) return true;
  if (dx < TOAST_FLING_MIN_PX) return false;
  return velocity >= TOAST_FLING_SPEED;
}

export interface PointerAt {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
}

export type SwipeStep = "still" | "scroll" | "drag";

export interface Swipe {
  readonly id: number;
  moved(): boolean;
  move(at: PointerAt): SwipeStep;
  gesture(width: number): SwipeGesture;
}

const LEFT_GIVE = 14;
const LEFT_DRAG_SHARE = 0.2;

export function createSwipe(down: PointerAt): Swipe {
  const sampler: SwipeSampler = { lastX: down.clientX, lastAt: down.timeStamp, velocity: 0 };
  let moved = false;
  let dx = 0;
  return {
    id: down.pointerId,
    moved: () => moved,
    move: (at) => {
      const across = at.clientX - down.clientX;
      if (!moved) {
        if (Math.abs(across) <= TOAST_SWIPE_SLOP) return "still";
        if (Math.abs(at.clientY - down.clientY) > Math.abs(across)) return "scroll";
        moved = true;
      }
      sampleSwipeVelocity(sampler, at.clientX, at.timeStamp);
      dx = across > 0 ? across : Math.max(-LEFT_GIVE, across * LEFT_DRAG_SHARE);
      return "drag";
    },
    gesture: (width) => ({ dx, velocity: sampler.velocity, width })
  };
}
