/*
 * read-when: One record that cannot be drawn keeps the others off the rail, or is said again and again.
 */

import type { Item } from "../../../../contract/record.ts";

export function createDrawEach(): (items: readonly Item[], draw: (item: Item) => void) => void {
  const said = new Set<string>();
  return (items, draw) => {
    for (const item of items) {
      try {
        draw(item);
      } catch (error) {
        if (said.has(item.id)) continue;
        said.add(item.id);
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };
}
