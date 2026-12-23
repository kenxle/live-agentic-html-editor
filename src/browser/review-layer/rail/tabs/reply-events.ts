/*
 * read-when: Reading a new field of what the reply poll delivers.
 */

import { isJsonObject } from "../../../../contract/json-object.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import { isItemState } from "../../../../contract/record.ts";
import type { FoldedReply, ItemState } from "../../../../contract/record.ts";
import { REPLY_STATUSES } from "../../../../contract/replies.ts";
import type { Suggestion } from "../../../../contract/replies.ts";

export interface FoldedEvent {
  readonly kind: "folded";
  readonly item: string;
  readonly rev: number;
  readonly accepted: boolean;
  readonly state: ItemState | null;
  readonly notOnPage: boolean;
  readonly reply: FoldedReply;
}
export interface RejectedEvent { readonly kind: "rejected"; readonly detail: string }
export interface SeenEvent { readonly kind: "seen"; readonly item: string; readonly stamp: string }
export type PolledEvent = FoldedEvent | RejectedEvent | SeenEvent;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function suggestionsOf(value: unknown): readonly Suggestion[] {
  const list: readonly unknown[] = Array.isArray(value) ? value : [];
  return list.flatMap((entry) => {
    if (!isJsonObject(entry)) return [];
    const { block, from, to } = entry;
    return typeof block === "number" && typeof from === "string" && typeof to === "string" ? [{ block, from, to }] : [];
  });
}

function replyOf(value: unknown, at: string | null): FoldedReply | null {
  const reply = isJsonObject(value) ? value : {};
  const status = REPLY_STATUSES.find((known) => known === reply["status"]);
  if (status === undefined) return null;
  const files: readonly unknown[] = Array.isArray(reply["files"]) ? reply["files"] : [];
  return {
    status,
    agent: text(reply["agent"]),
    reason: text(reply["reason"]),
    text: text(reply["text"]),
    files: [...files],
    at,
    user_needs_to_see_reply: reply["user_needs_to_see_reply"] === true,
    ...(reply["proofread"] === true ? { proofread: true, suggestions: suggestionsOf(reply["suggestions"]) } : {})
  };
}

function rejected(event: JsonObject): RejectedEvent {
  const line = event["line"];
  const where = typeof line === "number" || typeof line === "string" ? String(line) : "?";
  return {
    kind: "rejected",
    detail: (text(event["file"]) ?? "a reply file") + " line " + where + ": " + (text(event["reason"]) ?? "unreadable")
  };
}

export function readPolledEvent(value: unknown): PolledEvent | null {
  if (!isJsonObject(value)) return null;
  if (value["event"] === "reply.rejected") return rejected(value);
  const item = text(value["item"]);
  if (item === null) return null;
  if (value["event"] === "reply.seen") {
    const stamp = text(value["stamp"]);
    return stamp === null ? null : { kind: "seen", item, stamp };
  }
  if (value["event"] !== "reply.folded") return null;
  const reply = replyOf(value["reply"], text(value["ts"]));
  const rev = value["rev"];
  if (reply === null || typeof rev !== "number") return null;
  const state = value["state"];
  return {
    kind: "folded", item, rev, reply,
    accepted: value["accepted"] === true,
    state: isItemState(state) ? state : null,
    notOnPage: value["handled_not_on_page"] === true
  };
}
