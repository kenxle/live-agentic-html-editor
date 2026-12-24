/*
 * read-when: Changing what a card shows.
 */

import type { Failure } from "../../../contract/failures.ts";
import { KIND, STATE, isHandEdit } from "../../../contract/record.ts";
import { REPLY_STATUS } from "../../../contract/replies.ts";
import type { Item, ItemState, Kind } from "../../../contract/record.ts";
import { isClosedByReviewer, isOutstanding } from "../../../domain/item-status.ts";
import { displayState, toolRoundOf } from "../../../domain/tool-round.ts";
import { listOf } from "../../../domain/values.ts";
import type { StoredItem, StoredReply } from "../../../domain/values.ts";
import { COLLAPSED_LINE_MAX, collapsedLineText, isQuietDraft } from "./card-words.ts";
import type { ChoicePage } from "./choice-answer.ts";
import { MARK_DONE } from "./head-words.ts";

export type DrawnState = ItemState | "held";
export type ChipState = DrawnState | "refused";
export interface TurnView {
  readonly who: string;
  readonly at: string | null;
  readonly text: string;
  readonly files: readonly string[];
  readonly loud: boolean;
}
export interface ChipView {
  readonly state: ChipState;
  readonly words: string;
  readonly closedByReviewer: boolean;
  readonly closeable: boolean;
}
export interface CardView {
  readonly kind: string;
  readonly at: string | null;
  readonly state: DrawnState;
  readonly chip: ChipView;
  readonly quiet: boolean;
  readonly handEdit: boolean;
  readonly quote: string;
  readonly badges: readonly string[];
  readonly earlier: readonly TurnView[];
  readonly reply: TurnView | null;
  readonly notice: string;
  readonly line: string;
  readonly folded: boolean;
}
export interface CardInputs {
  readonly item: Item;
  readonly state: ItemState | null;
  readonly held: boolean;
  readonly refusal: Failure | null;
  readonly badges: readonly Failure[];
  readonly message: StoredReply | null;
  readonly notice: string | null;
  readonly folded: boolean;
  readonly closeable: boolean;
  readonly page: ChoicePage | null;
}

const NOBODY = "agent";
const NOT_SENT = "Not sent";
const QUESTION = "Question";
const KIND_WORDS: Readonly<Record<Kind, string>> = {
  [KIND.COMMENT]: "Comment",
  [KIND.EDIT]: "Edit",
  [KIND.DELETE]: "Deletion",
  [KIND.FORMAT_ONLY]: "Formatting",
  [KIND.NOTE]: "Note",
  [KIND.CHOICE]: "Choice"
};
const STATE_WORDS: Readonly<Record<DrawnState, string>> = {
  [STATE.DRAFT]: "Draft",
  [STATE.READY]: "Open",
  [STATE.HANDLED]: "Done",
  [STATE.NOT_HANDLED]: "Open",
  held: "Held"
};

export function drawnState(item: Item, named: ItemState | null, held: boolean): DrawnState {
  const state = named ?? displayState(item) ?? item.state;
  return state === STATE.READY && held ? "held" : state;
}

export function withRefusal(badges: readonly Failure[], refusal: Failure | null): readonly Failure[] {
  return refusal === null || badges.some((badge) => badge.code === refusal.code) ? badges : [refusal, ...badges];
}

function asksReviewer(item: Item, state: DrawnState): boolean {
  return state === STATE.READY && item.reply?.status === REPLY_STATUS.QUESTION && toolRoundOf(item) === null;
}

function chipView(inputs: CardInputs, state: DrawnState): ChipView {
  const { item, refusal } = inputs;
  const closedByReviewer = state === STATE.HANDLED && isClosedByReviewer(item);
  if (refusal) return { state: "refused", words: NOT_SENT, closedByReviewer, closeable: false };
  const open = state === STATE.READY || state === STATE.NOT_HANDLED;
  const words = closedByReviewer ? MARK_DONE.CLOSED_CHIP : asksReviewer(item, state) ? QUESTION : STATE_WORDS[state];
  return {
    state,
    words,
    closedByReviewer,
    closeable: inputs.closeable && open && isOutstanding(item) && displayState(item) !== STATE.HANDLED
  };
}

function fileNames(files: readonly unknown[] | null | undefined): readonly string[] {
  return listOf(files).filter((file): file is string => typeof file === "string" && file !== "");
}

function replyView(message: StoredReply): TurnView {
  const loud = message.status === REPLY_STATUS.QUESTION;
  const agent = message.agent || NOBODY;
  return {
    who: loud ? "Question from " + agent : agent,
    at: message.at || null,
    text: message.text || message.reason || "",
    files: fileNames(message.files),
    loud
  };
}

function earlierView(prior: StoredReply): TurnView {
  const reason = prior.reason === prior.text ? null : prior.reason;
  const said = [prior.text, reason].filter(Boolean).join("\n\n");
  return {
    who: prior.agent || NOBODY,
    at: prior.at || null,
    text: said || (prior.status ?? ""),
    files: fileNames(prior.files),
    loud: false
  };
}

function quoteOf(item: StoredItem): string {
  return item.context?.quote ?? "";
}

export function cardView(inputs: CardInputs): CardView {
  const { item, message } = inputs;
  const state = drawnState(item, inputs.state, inputs.held);
  return {
    kind: KIND_WORDS[item.kind],
    at: item.updated_at || item.created_at || null,
    state,
    chip: chipView(inputs, state),
    quiet: isQuietDraft(item),
    handEdit: isHandEdit(item),
    quote: quoteOf(item),
    badges: withRefusal(inputs.badges, inputs.refusal).map((badge) => badge.message || badge.code),
    earlier: listOf(item.reply?.previous).map(earlierView),
    reply: message ? replyView(message) : null,
    notice: inputs.notice ?? "",
    line: collapsedLineText(item, COLLAPSED_LINE_MAX, inputs.page),
    folded: inputs.folded
  };
}

function sameFiles(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((file, at) => file === second[at]);
}

function sameTurn(first: TurnView, second: TurnView | undefined): boolean {
  return (
    second !== undefined &&
    first.who === second.who &&
    first.at === second.at &&
    first.text === second.text &&
    first.loud === second.loud &&
    sameFiles(first.files, second.files)
  );
}

export function sameTurns(first: readonly TurnView[], second: readonly TurnView[]): boolean {
  return first.length === second.length && first.every((turn, at) => sameTurn(turn, second[at]));
}
