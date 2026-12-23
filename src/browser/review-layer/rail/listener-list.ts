/*
 * read-when: Something that listens to the rail is not told, or one listener stops the others.
 */

import type { Unsubscribe } from "./rail-types.ts";

export interface ListenerList<Told extends readonly unknown[]> {
  readonly add: (run: (...told: Told) => void) => Unsubscribe;
  tell(...told: Told): void;
}

export function createListeners<Told extends readonly unknown[]>(): ListenerList<Told> {
  const listening: ((...told: Told) => void)[] = [];
  return {
    add: (run) => {
      listening.push(run);
      return () => {
        const at = listening.indexOf(run);
        if (at !== -1) listening.splice(at, 1);
      };
    },
    tell: (...told) => {
      for (const run of [...listening]) {
        try {
          run(...told);
        } catch {
          continue;
        }
      }
    }
  };
}
