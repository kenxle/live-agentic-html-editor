/*
 * read-when: A test of a rail tab's rules needs a comment, an answer to it, or the poll's event that carries one.
 */

import { STATE } from "../../../../../../src/contract/record.ts";
import type { FoldedReply, Item, ItemState } from "../../../../../../src/contract/record.ts";
import type { FoldedEvent } from "../../../../../../src/browser/review-layer/rail/tabs/reply-events.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";
import type { Fixtures, ItemOverrides } from "../../../../../support/data/record-fixtures.ts";

export const REVIEW = "tab-rules";
export const FIRST_AT = "2026-08-19T10:00:00.000Z";
export const LATER_AT = "2026-08-19T10:00:15.000Z";

export const fixtures: Fixtures = createFixtures({ seed: "tabs" });

export function comment(overrides: ItemOverrides = {}): Item {
  return fixtures.comment({ state: STATE.READY, note: "shorten this heading", ...overrides });
}

export function answer(overrides: Partial<FoldedReply> = {}): FoldedReply {
  return {
    status: "handled",
    agent: "claude",
    reason: null,
    text: null,
    files: [],
    at: FIRST_AT,
    user_needs_to_see_reply: false,
    ...overrides
  };
}

export const question = (overrides: Partial<FoldedReply> = {}): FoldedReply =>
  answer({ status: "question", text: "which heading do you mean?", ...overrides });

export const refusal = (overrides: Partial<FoldedReply> = {}): FoldedReply =>
  answer({ status: "not_handled", reason: "no such file", ...overrides });

export const flagged = (overrides: Partial<FoldedReply> = {}): FoldedReply =>
  answer({ text: "Made it, but in the Solution slide.", user_needs_to_see_reply: true, ...overrides });

const STATE_AFTER: Readonly<Record<FoldedReply["status"], ItemState>> = {
  handled: STATE.HANDLED,
  not_handled: STATE.NOT_HANDLED,
  question: STATE.READY
};

export function answered(item: Item, reply: FoldedReply): Item {
  return { ...item, state: STATE_AFTER[reply.status], reply };
}

export function foldedEvent(item: Item, reply: FoldedReply, overrides: Partial<FoldedEvent> = {}): FoldedEvent {
  return {
    kind: "folded",
    item: item.id,
    rev: item.rev,
    accepted: true,
    state: STATE_AFTER[reply.status],
    notOnPage: false,
    reply,
    ...overrides
  };
}
