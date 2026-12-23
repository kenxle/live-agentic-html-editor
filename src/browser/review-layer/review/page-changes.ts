/*
 * read-when: A guess for a lost comment is out of date.
 */

import { countsForAGuess } from "../anchoring/page-change.ts";
import type { PageChange } from "../anchoring/page-change.ts";
import type { KeptReading } from "../anchoring/kept-reading.ts";

export type ChangeSource = Pick<KeptReading, "onChanges" | "takeChanges" | "stop">;
export interface PageChanges {
  version(): number;
  bump(): void;
  stop(): void;
}

export function observePage(root: Document | Element): ChangeSource | null {
  if (!("MutationObserver" in globalThis)) return null;
  const listeners: ((changes: readonly MutationRecord[]) => void)[] = [];
  const tell = (changes: readonly MutationRecord[]): void => {
    if (changes.length > 0) for (const listener of listeners) listener(changes);
  };
  const observer = new MutationObserver(tell);
  observer.observe(root, { childList: true, characterData: true, attributes: true, subtree: true });
  return {
    onChanges: (listener) => {
      listeners.push(listener);
    },
    takeChanges: () => {
      tell(observer.takeRecords());
    },
    stop: () => {
      observer.disconnect();
    }
  };
}

export function watchPageChanges(source: ChangeSource, insideOpenEdit: () => (node: PageChange["target"]) => boolean): PageChanges {
  let version = 0;
  source.onChanges((changes) => {
    const isInside = insideOpenEdit();
    if (changes.some((change) => countsForAGuess(change) && !isInside(change.target))) version += 1;
  });
  return {
    version(): number {
      source.takeChanges();
      return version;
    },
    bump(): void {
      version += 1;
    },
    stop(): void {
      source.stop();
    }
  };
}
