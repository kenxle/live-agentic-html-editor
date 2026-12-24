/*
 * read-when: Changing which earlier messages of a thread are folded away.
 */

import type { ArchivedReply, Item, ThreadRound } from "../../../../contract/record.ts";
import { REPLY_STATUS } from "../../../../contract/replies.ts";
import type { ReplyStatus } from "../../../../contract/replies.ts";
import { REPLY_TEXT_MAX, boundData } from "../../../../domain/review-bounds.ts";
import { chronologicalThread, threadOf } from "../../../../domain/thread.ts";
import { isToolRound } from "../../../../domain/tool-round.ts";
import { listOf } from "../../../../domain/values.ts";
import type { StoredReply, StoredRound } from "../../../../domain/values.ts";
import { runSummary } from "../run-summary.ts";
import { answeredProofread } from "./proofread.ts";
import { agentName } from "./reply-words.ts";

export interface ThreadTurn {
  readonly side: "you" | "agent";
  readonly who: string;
  readonly at: string | null;
  readonly text: string;
  readonly files: readonly string[];
}
export interface ThreadView {
  readonly rounds: readonly (readonly ThreadTurn[])[];
  readonly folded: number;
  readonly hiddenTurns: number;
  readonly pending: ThreadTurn | null;
}

const SHORT_THREAD = 2;
const DID: Readonly<Record<ReplyStatus, string>> = {
  handled: "Did this.",
  not_handled: "Did not do this.",
  question: "Asked a question."
};

export function roundStartsExpanded(agent: Pick<ArchivedReply, "status"> | null, index: number, total: number): boolean {
  if (index === total - 1 || total <= SHORT_THREAD) return true;
  return agent?.status === REPLY_STATUS.QUESTION || agent?.status === REPLY_STATUS.NOT_HANDLED;
}

export function foldedRoundCount(rounds: readonly Pick<ThreadRound, "agent">[]): number {
  const firstOpen = rounds.findIndex((round, index) => roundStartsExpanded(round.agent, index, rounds.length));
  return Math.max(0, firstOpen);
}

function yourTurn(text: string, at: string | null | undefined): ThreadTurn {
  return { side: "you", who: "You", at: at || null, text, files: [] };
}

function agentsTurn(reply: StoredReply): ThreadTurn {
  const words = [reply.text, reply.reason === reply.text ? null : reply.reason].filter(Boolean).join("\n\n");
  return {
    side: "agent",
    who: agentName({ agent: reply.agent ?? null }),
    at: reply.at || null,
    text: words ? (boundData(words, REPLY_TEXT_MAX) ?? "") : reply.status ? DID[reply.status] : "",
    files: listOf(reply.files).filter((file): file is string => typeof file === "string" && file !== "")
  };
}

function turnsOf(round: StoredRound, isRun: boolean): readonly ThreadTurn[] {
  const { note, change, at } = round.reviewer ?? {};
  const said = [note, isRun || change === note ? null : change].filter(Boolean).join("\n");
  const agent = round.agent ?? {};
  return [...(said ? [yourTurn(said, at)] : []), ...listOf(agent.previous).map(agentsTurn), agentsTurn(agent)];
}

export function threadView(item: Item): ThreadView | null {
  if (threadOf(item).length === 0) return null;
  const isRun = runSummary(item) !== null;
  const exchanges = chronologicalThread(item).filter((round) => !isToolRound(round));
  const rounds = exchanges.map((round) => turnsOf(round, isRun));
  const folded = foldedRoundCount(exchanges);
  return {
    rounds,
    folded,
    hiddenTurns: rounds.slice(0, folded).reduce((sum, turns) => sum + turns.length, 0),
    pending: answeredProofread(item) ? yourTurn(item.note ?? "", item.updated_at) : null
  };
}

export function earlierWords(open: boolean, hiddenTurns: number): string {
  if (open) return "Hide earlier messages";
  return hiddenTurns === 1 ? "Show 1 earlier message" : "Show " + String(hiddenTurns) + " earlier messages";
}
