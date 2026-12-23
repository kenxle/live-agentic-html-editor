/*
 * read-when: A card turns amber too early, too late or never.
 */

import { AGENT_LIVENESS, livenessOverdue } from "../../../contract/agent-liveness.ts";
import type { Item } from "../../../contract/record.ts";
import { isUnansweredReady } from "../../../domain/item-status.ts";
import { waitState } from "./agent-answer.ts";
import type { AgentAnswer } from "./agent-answer.ts";
import { STATUS } from "./rail-names.ts";
import type { StorageStatus } from "./rail-names.ts";
import { ageLabel } from "./status-words.ts";

export interface CardWait {
  readonly overdue: boolean;
  readonly waitedMs: number | null;
  readonly text: string;
}

export interface WaitFacts {
  readonly status: StorageStatus | null;
  readonly answer: AgentAnswer | null;
  readonly refused: boolean;
  readonly held: boolean;
  readonly now: number;
}

const NOT_WAITING: CardWait = { overdue: false, waitedMs: null, text: "" };

export function waitsOnAgent(item: Item): boolean {
  return isUnansweredReady(item) && !item.handled_not_on_page;
}

export function cardWait(item: Item, facts: WaitFacts): CardWait {
  if (facts.status !== STATUS.STORED || facts.refused || facts.held || !waitsOnAgent(item)) return NOT_WAITING;
  const sent = Date.parse(item.updated_at || item.created_at || "");
  if (Number.isNaN(sent)) return NOT_WAITING;
  const waitedMs = Math.max(0, facts.now - sent);
  if (!livenessOverdue(waitState(facts.answer, facts.now), waitedMs)) return { overdue: false, waitedMs, text: "" };
  return { overdue: true, waitedMs, text: AGENT_LIVENESS.PROMINENT.CARD.replace("{age}", ageLabel(waitedMs)) };
}
