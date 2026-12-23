/*
 * read-when: A page change should wait for quiet, or a drawing that redraws itself starts replay.
 */

import { SKIP_TAGS } from "../anchoring/page-tree.ts";
import type { PassClock } from "./pass-schedule.ts";

export interface GateNode {
  readonly nodeType: number;
  readonly tagName?: string;
  readonly parentNode: GateNode | null;
}
export interface GateChange<N extends GateNode> {
  readonly target: N;
}
export interface MutationGate<N extends GateNode> {
  note(changes: readonly GateChange<N>[]): boolean;
  pending(): boolean;
  cancel(): void;
}
export interface GateOptions<N extends GateNode> {
  readonly clock: () => PassClock;
  readonly schedule: (cause: "change" | "quiet") => boolean;
  readonly insideOpenEdit: () => (node: N) => boolean;
}

export const QUIET_MS = 250;
export const QUIET_MAX_WAIT_MS = 2000;

function isInsideSkippedTag(node: GateNode): boolean {
  for (let at: GateNode | null = node; at; at = at.parentNode) {
    if (at.tagName !== undefined && Object.hasOwn(SKIP_TAGS, at.tagName.toLowerCase())) return true;
  }
  return false;
}

export function isInertBatch<N extends GateNode>(changes: readonly GateChange<N>[], insideOpenEdit: (node: N) => boolean): boolean {
  return changes.length > 0 && changes.every(({ target }) => isInsideSkippedTag(target) || insideOpenEdit(target));
}

export function createMutationGate<N extends GateNode>(options: GateOptions<N>): MutationGate<N> {
  let held: { readonly timer: number; readonly since: number } | null = null;

  const cancel = (): void => {
    if (held) options.clock().clearTimeout(held.timer);
    held = null;
  };

  return {
    note(changes: readonly GateChange<N>[]): boolean {
      if (!isInertBatch(changes, options.insideOpenEdit())) return options.schedule("change");
      const clock = options.clock();
      const now = clock.now();
      const since = held?.since ?? now;
      cancel();
      const wait = Math.max(0, Math.min(QUIET_MS, since + QUIET_MAX_WAIT_MS - now));
      const run = (): void => {
        held = null;
        options.schedule("quiet");
      };
      held = { timer: clock.setTimeout(run, wait), since };
      return false;
    },
    pending(): boolean {
      return held !== null;
    },
    cancel
  };
}
