/*
 * read-when: Changing a sentence of the Done tab or of an answer's toast.
 */

import { REPLY_STATUS, isChoice, isHandEdit } from "../../../../contract/record.ts";
import type { FoldedReply, Item } from "../../../../contract/record.ts";
import { isClosedByReviewer } from "../../../../domain/item-status.ts";
import { reviewerNote } from "../../../../domain/page-check.ts";
import { hasWords } from "../../../../domain/reply-unread.ts";
import { CONTEXT_MAX, REPLY_TEXT_MAX, boundData } from "../../../../domain/review-bounds.ts";
import { toolRoundOf } from "../../../../domain/tool-round.ts";
import type { StoredReply } from "../../../../domain/values.ts";
import { choiceAnswerText } from "../choice-answer.ts";
import type { ChoicePage } from "../choice-answer.ts";
import { runSummary } from "../run-summary.ts";
import { PROOFREAD, answeredProofread } from "./proofread.ts";

const NOT_ON_PAGE = " says this is done, but I could not find the change on your page. It is still open.";
const CLOSED = "You marked this done.";
const ID_REFUSED = "The agent could not carry the id into the source";
const TOAST_TEXT_MAX = 1200;
const TOAST_ABOUT_MAX = 120;

export function agentText(text: string | null): string {
  return boundData(text, REPLY_TEXT_MAX) ?? "";
}

export function agentName(reply: Pick<FoldedReply, "agent"> | null): string {
  return boundData(reply?.agent || "agent", CONTEXT_MAX) ?? "agent";
}

export function agentTurn(item: Item): StoredReply | null {
  const reply = item.reply;
  if (!reply || reply.status === REPLY_STATUS.QUESTION || toolRoundOf(item) !== null) return null;
  const said = reply.text || reply.reason;
  if (!said && item.handled_not_on_page) return null;
  const agent = agentName(reply);
  const did = isHandEdit(item) ? " carried this change into the source." : " did this.";
  return {
    status: reply.status,
    agent,
    reason: boundData(reply.reason, REPLY_TEXT_MAX),
    text: said ? agentText(said) : agent + did,
    files: reply.files,
    at: reply.at
  };
}

export function reviewerWords(item: Item, page: ChoicePage | null): string {
  const note = reviewerNote(item);
  if (isChoice(item)) {
    const pressed = choiceAnswerText(item, page);
    return note ? pressed + "\n" + note : pressed;
  }
  if (isHandEdit(item)) return note ?? "";
  if (note && item.change && note !== item.change) return note + "\n" + item.change;
  return note || item.change || item.after || "";
}

function toolRoundNotice(reply: FoldedReply | null): string | null {
  if (reply?.status !== REPLY_STATUS.NOT_HANDLED) return null;
  const why = [reply.reason, reply.text].find(hasWords);
  return why === undefined ? ID_REFUSED + "." : ID_REFUSED + ": " + agentText(why);
}

export function noticeOf(item: Item): string | null | undefined {
  if (isClosedByReviewer(item)) return CLOSED;
  if (toolRoundOf(item) !== null) return toolRoundNotice(item.reply);
  if (item.reply && item.handled_not_on_page) return agentName(item.reply) + NOT_ON_PAGE;
  return answeredProofread(item) ? PROOFREAD.WAITING : undefined;
}

export function staleNotice(agent: string): string {
  return agent + " answered an older version of this, so it is still open. Nothing was lost.";
}

export function followUpNotice(held: boolean): string {
  return "Follow-up saved. " + (held ? "It waits with your other held messages." : "It is on its way to the agent.");
}

export function toastLabel(reply: FoldedReply): string {
  if (reply.status === REPLY_STATUS.QUESTION) return "Question";
  if (reply.status === REPLY_STATUS.NOT_HANDLED) return "Not done";
  return agentName(reply) + " says";
}

export function toastText(reply: FoldedReply): string {
  const said = reply.text || reply.reason;
  if (hasWords(said)) return clip(agentText(said), TOAST_TEXT_MAX);
  if (reply.status === REPLY_STATUS.QUESTION) return agentName(reply) + " has a question about this.";
  if (reply.status === REPLY_STATUS.NOT_HANDLED) return agentName(reply) + " did not do this one.";
  return agentName(reply) + " answered this.";
}

function aboutWords(item: Item): string | null {
  const run = runSummary(item);
  if (run) return run.first;
  if (isHandEdit(item)) return item.change || item.context.quote;
  return item.context.quote || item.note || item.change;
}

export function aboutLine(item: Item): string {
  return clip(aboutWords(item), TOAST_ABOUT_MAX);
}

export function clip(text: string | null, max: number): string {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut) + "...";
}

export function waitingSentence(counts: { readonly total: number; readonly questions: number }): string {
  const { total, questions } = counts;
  if (total < 1) return "";
  if (total === 1) return questions > 0 ? "1 reply is waiting, and it is a question." : "1 reply is waiting.";
  const head = String(total) + " replies are waiting";
  if (questions < 1) return head + ".";
  if (questions === 1) return head + ", 1 of them is a question.";
  if (questions === total) return head + ", and they are all questions.";
  return head + ", " + String(questions) + " of them are questions.";
}
