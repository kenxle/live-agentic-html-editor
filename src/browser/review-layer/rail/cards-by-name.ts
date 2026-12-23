/*
 * read-when: A notice, a badge or a clash that comes during a load is not on its card, or is slow to come.
 */

import type { Failure } from "../../../contract/failures.ts";
import type { Item, ItemState } from "../../../contract/record.ts";
import type { Rail } from "./rail-types.ts";
import type { CardsComing } from "./tabs/done-types.ts";

export interface CardsByName {
  readonly upsertCard: (item: Item) => void;
  readonly setCardState: (id: string, state: ItemState) => void;
  readonly setCardNotice: (id: string, text: string | null) => void;
  readonly setCardBadge: (id: string, failure: Failure) => void;
  readonly attachCardNode: (id: string, node: HTMLElement) => void;
  readonly together: (run: () => void) => void;
}

interface Owed {
  readonly id: string;
  readonly say: () => void;
}

export function createCardsByName(
  rail: Pick<Rail, "upsertCard" | "setCardState" | "setCardNotice" | "setCardBadge" | "attachCardNode">,
  coming: CardsComing
): CardsByName {
  let owed: Owed[] | null = null;

  function tell(id: string, say: () => void): void {
    if (owed && !coming.isIn(id)) {
      owed.push({ id, say });
      return;
    }
    coming.letIn([id]);
    say();
  }

  function together(run: () => void): void {
    const mine: Owed[] = [];
    const errors: unknown[] = [];
    const attempt = (act: () => void): void => {
      try {
        act();
      } catch (error) {
        errors.push(error);
      }
    };
    owed = mine;
    attempt(run);
    owed = null;
    coming.letIn(mine.map(({ id }) => id));
    for (const { say } of mine) attempt(say);
    if (errors.length > 0) throw errors[0];
  }

  return {
    together,
    upsertCard: (item) => {
      tell(item.id, () => { rail.upsertCard(item); });
    },
    setCardState: (id, state) => {
      tell(id, () => { rail.setCardState(id, state); });
    },
    setCardNotice: (id, text) => {
      tell(id, () => { rail.setCardNotice(id, text); });
    },
    setCardBadge: (id, failure) => {
      tell(id, () => { rail.setCardBadge(id, failure); });
    },
    attachCardNode: (id, node) => {
      tell(id, () => { rail.attachCardNode(id, node); });
    }
  };
}
