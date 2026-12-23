/*
 * read-when: A card keeps showing an old record, or is drawn at every refresh.
 */

import type { Item } from "../../../../contract/record.ts";

export interface RecordMemory {
  isDrawn(item: Item, card: HTMLElement | null, also: string): boolean;
  drew(item: Item, card: HTMLElement | null, also: string): void;
  forget(id: string): void;
  ids(): readonly string[];
  clear(): void;
}

export function sameRecord(first: Item, second: Item): boolean {
  const a = Object.entries(first);
  const b = new Map<string, unknown>(Object.entries(second));
  return a.length === b.size && a.every(([field, value]) => b.has(field) && Object.is(b.get(field), value));
}

export function createRecordMemory(): RecordMemory {
  const drawn = new Map<string, { item: Item; card: HTMLElement | null; also: string }>();
  return {
    isDrawn: (item, card, also) => {
      const held = drawn.get(item.id);
      return held !== undefined && held.card === card && held.also === also && sameRecord(held.item, item);
    },
    drew: (item, card, also) => {
      drawn.set(item.id, { item, card, also });
    },
    forget: (id) => {
      drawn.delete(id);
    },
    ids: () => [...drawn.keys()],
    clear: () => {
      drawn.clear();
    }
  };
}
