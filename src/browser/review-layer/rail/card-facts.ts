/*
 * read-when: Adding a fact the rail keeps about a card, or a tab's count is wrong.
 */

import type { Failure } from "../../../contract/failures.ts";
import { STATE } from "../../../contract/record.ts";
import { REPLY_STATUS } from "../../../contract/replies.ts";
import type { Item, ItemState } from "../../../contract/record.ts";
import { displayState } from "../../../domain/tool-round.ts";
import type { StoredReply } from "../../../domain/values.ts";
import type { CardNode } from "./card-node.ts";
import { paneForItem } from "./card-place.ts";
import { drawnState } from "./card-view.ts";
import type { DrawnState } from "./card-view.ts";
import { waitsOnAgent } from "./card-wait.ts";
import { isQuietDraft } from "./card-words.ts";
import { TAB } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import type { CardFacts, CardMessage } from "./rail-types.ts";

export interface CardTally {
  readonly active: number;
  readonly done: number;
  readonly open: number;
  readonly total: number;
}
export interface Card {
  readonly id: string;
  readonly sequence: number;
  item: Item;
  named: ItemState | null;
  held: boolean;
  badges: readonly Failure[];
  message: CardMessage | null;
  notice: string | null;
  share: CardTally;
  drawn: CardNode | null;
  stands: TabName | null;
  readonly before: HTMLElement[];
  readonly attached: HTMLElement[];
  readonly after: HTMLElement[];
}

export const NO_CARDS: CardTally = { active: 0, done: 0, open: 0, total: 0 };

export function newCard(item: Item, sequence: number): Card {
  return {
    id: item.id,
    sequence,
    item,
    named: null,
    held: false,
    badges: [],
    message: null,
    notice: null,
    share: NO_CARDS,
    drawn: null,
    stands: null,
    before: [],
    attached: [],
    after: []
  };
}

export function stateOf(card: Card): DrawnState {
  return drawnState(card.item, card.named, card.held);
}

export function shareOf(card: Card): CardTally {
  if (isQuietDraft(card.item)) return { ...NO_CARDS, total: 1 };
  const done = paneForItem(card.item) === TAB.DONE;
  return { active: done ? 0 : 1, done: done ? 1 : 0, open: stateOf(card) === STATE.HANDLED ? 0 : 1, total: 1 };
}

export function recount(tally: CardTally, old: CardTally, next: CardTally): CardTally {
  return {
    active: tally.active - old.active + next.active,
    done: tally.done - old.done + next.done,
    open: tally.open - old.open + next.open,
    total: tally.total - old.total + next.total
  };
}

export function followsTheAgent(card: Card): boolean {
  const state = stateOf(card);
  if (state === STATE.READY || state === "held" || waitsOnAgent(card.item)) return true;
  return card.named !== null && card.named !== displayState(card.item);
}

export function messageOf(reply: StoredReply): CardMessage {
  return {
    status: reply.status ?? null,
    agent: reply.agent || "agent",
    reason: reply.reason || null,
    text: reply.text || null,
    files: reply.files ?? [],
    at: reply.at || null,
    loud: reply.status === REPLY_STATUS.QUESTION
  };
}

export function factsOf(card: Card): CardFacts {
  const { item, badges, message, notice } = card;
  return { item, state: stateOf(card), pane: paneForItem(item), badges, agentMessage: message, notice };
}
