/*
 * read-when: The page reloads under someone who is working, or never reloads.
 */

import { GROUP } from "../listeners.ts";
import type { ListenerRegistry, ListenerTarget } from "../listeners.ts";

export interface ActivityEvent { readonly isTrusted?: boolean }
export interface ReaderActivity {
  since: () => number;
  busyMs: (ms?: number) => number;
  isRecent: () => boolean;
}

export const INTERACTION_BUSY_MS = 10000;

const ACTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

export function createReaderActivity(options: {
  readonly document: ListenerTarget<ActivityEvent>;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly now: () => number;
}): ReaderActivity {
  const { document: doc, listeners, now } = options;
  let lastAt: number | null = null;
  let busyFor = INTERACTION_BUSY_MS;

  function acted(event: ActivityEvent): void {
    if (event.isTrusted !== false) lastAt = now();
  }

  const since = (): number => (lastAt === null ? Infinity : now() - lastAt);

  for (const type of ACTS) listeners.on(doc, type, acted, { capture: true, passive: true }, GROUP.INTERACTION);

  return {
    since,
    busyMs: (ms) => {
      if (ms !== undefined && ms >= 0) busyFor = ms;
      return busyFor;
    },
    isRecent: () => since() < busyFor
  };
}
