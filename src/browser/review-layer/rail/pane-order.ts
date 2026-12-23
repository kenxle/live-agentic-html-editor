/*
 * read-when: Placing a card is slow, or moves a card that should stay.
 */

import { placeIn, standsBefore } from "./card-place.ts";
import type { Placed } from "./card-place.ts";

export interface OrderedNode {
  readonly parentNode: unknown;
  readonly nextSibling: unknown;
}
export interface OrderedPane<N extends OrderedNode> {
  insertBefore(node: N, before: N | null): unknown;
}
export interface PlacedNode<N extends OrderedNode = HTMLElement> extends Placed {
  readonly node: N;
}
export interface PaneOrder<N extends OrderedNode = HTMLElement> {
  place(card: PlacedNode<N>): boolean;
  drop(node: N): void;
}

export function createPaneOrder<N extends OrderedNode>(pane: OrderedPane<N>): PaneOrder<N> {
  const order: PlacedNode<N>[] = [];
  const known = new Map<N, PlacedNode<N>>();

  function drop(node: N): void {
    const card = known.get(node);
    if (!card) return;
    order.splice(placeIn(order, card) - 1, 1);
    known.delete(node);
  }

  function staysAt(at: number, card: PlacedNode<N>): boolean {
    const before = order[at - 1];
    const after = order[at + 1];
    if (before && !standsBefore(before, card)) return false;
    if (after && !standsBefore(card, after)) return false;
    return card.node.parentNode === pane && card.node.nextSibling === (after?.node ?? null);
  }

  return {
    place: (card) => {
      const old = known.get(card.node);
      const at = old ? placeIn(order, old) - 1 : -1;
      if (old && staysAt(at, card)) {
        order[at] = card;
        known.set(card.node, card);
        return false;
      }
      drop(card.node);
      const to = placeIn(order, card);
      const after = order[to]?.node ?? null;
      order.splice(to, 0, card);
      known.set(card.node, card);
      if (card.node.parentNode === pane && card.node.nextSibling === after) return false;
      pane.insertBefore(card.node, after);
      return true;
    },
    drop
  };
}
