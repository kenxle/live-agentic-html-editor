/*
 * read-when: During a load a card comes in above one that is already drawn, or a pane says it is empty.
 */

import { STATE, isHandEdit } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { activityAt, paneForItem, standsBefore } from "./card-place.ts";
import { TABS } from "./rail-names.ts";

export const CARDS_COMING_ATTR = "data-lahe-coming";

const isOpenComment = (item: Item): boolean => item.state !== STATE.HANDLED && !isHandEdit(item);

function byLastChange(first: Item, second: Item): number {
  const [a, b] = [first, second].map((item) => item.updated_at || item.created_at);
  if (a === undefined || b === undefined || a === b) return 0;
  return a > b ? -1 : 1;
}

export function comingOrder(items: readonly Item[]): readonly Item[] {
  const asTabsDraw = [...items.filter(isOpenComment).reverse().sort(byLastChange), ...items.filter((item) => !isOpenComment(item))];
  const placed = asTabsDraw.map((item, sequence) => ({ item, at: activityAt(item), sequence }));
  return TABS.flatMap((tab) =>
    placed
      .filter(({ item }) => paneForItem(item) === tab)
      .sort((first, second) => (standsBefore(first, second) ? -1 : 1))
      .map(({ item }) => item)
  );
}
