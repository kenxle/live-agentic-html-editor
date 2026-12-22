/*
 * read-when: A mark shows the wrong range or color, or painting many marks is slow.
 */

import type { HighlightName } from "./highlight-names.ts";

export interface RangeSet<R> {
  readonly size: number;
  add(range: R): unknown;
  delete(range: R): boolean;
  clear(): void;
}
export interface RangeRegistry<R> {
  get(name: string): RangeSet<R> | undefined;
  set(name: string, ranges: RangeSet<R>): unknown;
  delete(name: string): boolean;
}
export interface PaintedRanges<R> {
  paint: (id: string, range: R, name: HighlightName) => void;
  nameOf: (id: string) => HighlightName | null;
  rangeFor: (id: string) => R | null;
  clear: (id: string) => boolean;
  ids: () => readonly string[];
  isHidden: () => boolean;
  setHidden: (hidden: boolean) => void;
  removeAll: () => void;
}

interface Mark<R> {
  readonly range: R;
  readonly name: HighlightName;
}

export function createPaintedRanges<R>(registry: RangeRegistry<R>, makeSet: () => RangeSet<R>): PaintedRanges<R> {
  const marks = new Map<string, Mark<R>>();
  const sets = new Map<HighlightName, RangeSet<R>>();
  let hidden = false;

  const setFor = (name: HighlightName): RangeSet<R> => {
    const own = sets.get(name) ?? makeSet();
    sets.set(name, own);
    if (registry.get(name) !== own) registry.set(name, own);
    return own;
  };

  const take = (mark: Mark<R>): void => {
    setFor(mark.name).delete(mark.range);
  };

  return {
    paint: (id, range, name) => {
      const previous = marks.get(id);
      if (previous) take(previous);
      marks.set(id, { range, name });
      const set = setFor(name);
      if (!hidden) set.add(range);
    },
    nameOf: (id) => marks.get(id)?.name ?? null,
    rangeFor: (id) => marks.get(id)?.range ?? null,
    clear: (id) => {
      const mark = marks.get(id);
      if (!mark) return false;
      marks.delete(id);
      take(mark);
      return true;
    },
    ids: () => [...marks.keys()],
    isHidden: () => hidden,
    setHidden: (next) => {
      if (next === hidden) return;
      hidden = next;
      for (const name of sets.keys()) {
        const set = setFor(name);
        if (hidden) set.clear();
      }
      if (hidden) return;
      for (const { name, range } of marks.values()) setFor(name).add(range);
    },
    removeAll: () => {
      marks.clear();
      for (const [name, set] of sets) {
        set.clear();
        registry.delete(name);
      }
      sets.clear();
    }
  };
}
