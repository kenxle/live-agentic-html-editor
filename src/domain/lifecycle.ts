/*
 * read-when: Changing the item states, who may move an item between them, or what one reply does to one item.
 */

import { CLOSED_BY_REVIEWER, STATE, isItemState } from "../contract/record.ts";
import type { Item, ItemState } from "../contract/record.ts";
import { REPLY_STATUS, REPLY_STATUSES } from "../contract/replies.ts";
import type { ReplyStatus } from "../contract/replies.ts";
import { isClosedByReviewer, isDraft } from "./item-status.ts";
import { nowIso } from "./mint.ts";
import { threadOf } from "./thread.ts";

export const ACTOR = { REVIEWER: "reviewer", AGENT: "agent", HELPER: "helper" } as const;
export type Actor = (typeof ACTOR)[keyof typeof ACTOR];

type Mover = typeof ACTOR.REVIEWER | typeof ACTOR.AGENT;

interface StateRule {
  readonly moves: { readonly [M in Mover]: readonly ItemState[] };
  readonly deletable: boolean;
}

const RULES: { readonly [S in ItemState]: StateRule } = {
  draft: { moves: { reviewer: ["draft", "ready", "not_handled"], agent: [] }, deletable: true },
  ready: { moves: { reviewer: ["ready", "draft", "handled"], agent: ["handled", "not_handled"] }, deletable: true },
  handled: { moves: { reviewer: ["ready"], agent: [] }, deletable: false },
  not_handled: { moves: { reviewer: ["draft", "ready", "handled"], agent: [] }, deletable: true }
};

const REPLY_TARGET: { readonly [S in ReplyStatus]: ItemState | null } = {
  handled: STATE.HANDLED,
  not_handled: STATE.NOT_HANDLED,
  question: null
};

export interface ReplyInput {
  readonly rev: number;
  readonly status: string;
  readonly page_shows_change?: boolean | null;
}

export type ReplyDecision =
  | { readonly accepted: false; readonly state: ItemState; readonly refusal: string }
  | { readonly accepted: true; readonly state: ItemState; readonly refusal: null }
  | { readonly accepted: true; readonly state: ItemState; readonly refusal: null; readonly not_on_page: true };

export function canTransition(from: ItemState, to: ItemState, actor: Actor): boolean {
  if (!isItemState(from) || (actor !== ACTOR.REVIEWER && actor !== ACTOR.AGENT)) return false;
  return RULES[from].moves[actor].includes(to);
}

export function assertTransition(from: ItemState, to: ItemState, actor: Actor): ItemState {
  if (!canTransition(from, to, actor)) {
    throw new Error(
      "illegal lifecycle transition: " + from + " -> " + to + " by " + actor + ". Legal transitions are listed in src/domain/lifecycle.ts"
    );
  }
  return to;
}

export function canDelete(state: ItemState, actor: Actor): boolean {
  return actor === ACTOR.REVIEWER && isItemState(state) && RULES[state].deletable;
}

export function canClose(item: Pick<Item, "state"> | null | undefined): boolean {
  return item !== null && item !== undefined && canTransition(item.state, STATE.HANDLED, ACTOR.REVIEWER);
}

export function closeItem(item: Item, at?: string | null): Item {
  return {
    ...item,
    state: assertTransition(item.state, STATE.HANDLED, ACTOR.REVIEWER),
    closed_by: CLOSED_BY_REVIEWER,
    closed_at: at || nowIso(),
    handled_not_on_page: false
  };
}

export function undoTakesBack(item: Pick<Item, "state" | "reply" | "thread"> | null | undefined): boolean {
  if (item === null || item === undefined) return false;
  if (item.state === STATE.HANDLED) return true;
  if (item.state === STATE.NOT_HANDLED) return false;
  return !!item.reply || threadOf(item).length > 0;
}

export function replyApplies(item: Pick<Item, "rev">, rev: unknown): boolean {
  return typeof rev === "number" && item.rev === rev;
}

export function applyReply(item: Item, reply: ReplyInput): ReplyDecision {
  const refuse = (refusal: string): ReplyDecision => ({ accepted: false, state: item.state, refusal });
  const status = REPLY_STATUSES.find((known) => known === reply.status);
  if (status === undefined) return refuse("unknown reply status " + reply.status);
  if (isClosedByReviewer(item)) return refuse("the reviewer marked this item done; it takes no reply");
  if (!replyApplies(item, reply.rev)) {
    return refuse(
      "reply names rev " + String(reply.rev) + " but the item is at rev " + String(item.rev) +
        "; the reviewer reworded it, so it stays outstanding"
    );
  }
  if (isDraft(item)) {
    return refuse("the item is a draft (the reviewer is still writing or rewording it); only a ready item is actionable");
  }
  const to = REPLY_TARGET[status];
  if (to === null) return { accepted: true, state: item.state, refusal: null };
  if (status === REPLY_STATUS.HANDLED && reply.page_shows_change === false) {
    return { accepted: true, state: item.state, refusal: null, not_on_page: true };
  }
  if (!canTransition(item.state, to, ACTOR.AGENT)) {
    return refuse("an agent may not move an item from " + item.state + " to " + to + "; only a ready item is actionable");
  }
  return { accepted: true, state: to, refusal: null };
}
