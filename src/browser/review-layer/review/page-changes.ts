/*
 * read-when: A guess for a lost comment is out of date.
 */

import { countsAsChange } from "../anchoring/page-reading.ts";

export interface PageChanges {
  version(): number;
  bump(): void;
  stop(): void;
}

export function watchPageChanges(root: Document | Element, insideOpenEdit: () => (node: Node) => boolean): PageChanges | null {
  if (!("MutationObserver" in globalThis)) return null;
  let version = 0;
  const read = (changes: readonly MutationRecord[]): void => {
    if (changes.length === 0) return;
    const isInside = insideOpenEdit();
    if (changes.some((change) => countsAsChange(change) && !isInside(change.target))) version += 1;
  };
  const observer = new MutationObserver(read);
  observer.observe(root, { childList: true, characterData: true, attributes: true, subtree: true });
  return {
    version(): number {
      read(observer.takeRecords());
      return version;
    },
    bump(): void {
      version += 1;
    },
    stop(): void {
      observer.disconnect();
    }
  };
}
