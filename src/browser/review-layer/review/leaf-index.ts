/*
 * read-when: A block is added that is already further down the page.
 */

import { insertPointAfter, leavesAfter } from "../anchoring/blocks.ts";

export interface LeafIndex<E> {
  readonly holds: (words: string, except: ReadonlySet<E>) => boolean;
  readonly wrote: (come: () => readonly E[]) => void;
}

export function createLeafIndex<E extends { readonly isConnected: boolean }>(
  leaves: () => readonly E[],
  wordsOf: (leaf: E) => string
): LeafIndex<E> {
  let byWords: Map<string, Set<E>> | null = null;
  const add = (index: Map<string, Set<E>>, leaf: E): void => {
    const words = wordsOf(leaf);
    const same = index.get(words);
    if (same) same.add(leaf);
    else index.set(words, new Set([leaf]));
  };
  const index = (): ReadonlyMap<string, ReadonlySet<E>> => {
    if (byWords) return byWords;
    byWords = new Map();
    for (const leaf of leaves()) add(byWords, leaf);
    return byWords;
  };
  return {
    holds: (words, except) =>
      [...(index().get(words) ?? [])].some((leaf) => !except.has(leaf) && leaf.isConnected && wordsOf(leaf) === words),
    wrote: (come) => {
      if (byWords) for (const leaf of come()) add(byWords, leaf);
    }
  };
}

export function nextLeafAfter(last: Element): Element | null {
  return leavesAfter<Node, Element>(last.ownerDocument.body, insertPointAfter<Node, Element>(last), 1)[0] ?? null;
}
