/*
 * read-when: A blank notes page does not open ready to type, or a page that has content does.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { PLACEMENT } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { isReplayable } from "../../../domain/item-status.ts";
import { leafWalk } from "../anchoring/blocks.ts";

function hasContent(page: Document): boolean {
  return leafWalk<Node, Element>(page.body).some((leaf) => !isInsideOverlay(leaf) && !leaf.closest("details.frontmatter"));
}

export function emptyPageStart(page: Document, items: () => readonly Item[]): Element | null {
  if (hasContent(page)) return null;
  if (items().some((item) => item.placement === PLACEMENT.START_OF_CONTAINER && isReplayable(item))) return null;
  const [main, another] = page.getElementsByTagName("main");
  return main && !another ? main : page.body;
}
