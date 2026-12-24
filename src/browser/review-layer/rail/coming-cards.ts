/*
 * read-when: The rail's counts are wrong while cards still come in, or a card that came late stands in the wrong place.
 */

import type { Item } from "../../../contract/record.ts";
import { NO_CARDS, newCard, recount, shareOf } from "./card-facts.ts";
import type { CardTally } from "./card-facts.ts";

export interface ComingCard {
  readonly item: Item;
  readonly sequence: number;
  readonly share: CardTally;
}
export interface ComingCards {
  readonly tally: () => CardTally;
  readonly waiting: () => Iterable<ComingCard>;
  readonly take: (id: string) => ComingCard | null;
  readonly expect: (items: readonly Item[], isDrawn: (id: string) => boolean, sequence: number) => number;
}

export function createComingCards(): ComingCards {
  const coming = new Map<string, ComingCard>();
  let tally = NO_CARDS;
  return {
    tally: () => tally,
    waiting: () => coming.values(),
    take: (id) => {
      const known = coming.get(id);
      if (!known) return null;
      coming.delete(id);
      tally = recount(tally, known.share, NO_CARDS);
      return known;
    },
    expect: (items, isDrawn, sequence) => {
      const before = new Map(coming);
      coming.clear();
      tally = NO_CARDS;
      const last = sequence + items.filter(({ id }) => !isDrawn(id) && !before.has(id)).length;
      let next = last;
      for (const item of items) {
        if (isDrawn(item.id)) continue;
        const share = shareOf(newCard(item, 0));
        coming.set(item.id, { item, share, sequence: before.get(item.id)?.sequence ?? next-- });
        tally = recount(tally, NO_CARDS, share);
      }
      return last;
    }
  };
}
