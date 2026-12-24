/*
 * read-when: Changing which events the log refuses to store, or the code and reason a refused one gets.
 */

import { validateChoice } from "../../contract/choice.ts";
import { EVENT } from "../../contract/events.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { REPLY_STAMP_MAX } from "../../contract/record.ts";
import { validateRun } from "../../domain/run-check.ts";

const REPLY_SEEN_KEYS: readonly string[] = ["event", "event_id", "ts", "seq", "review", "item", "stamp"];

export interface Rejection {
  readonly event_id?: string;
  readonly code?: string;
  readonly reason: string;
}

function replySeenProblem(event: JsonObject): string | null {
  const item = event["item"];
  if (typeof item !== "string" || item === "") return "reply.seen needs an item id";
  const stamp = event["stamp"];
  if (typeof stamp !== "string" || stamp === "" || stamp.length > REPLY_STAMP_MAX) {
    return "reply.seen needs a stamp of 1 to " + String(REPLY_STAMP_MAX) + " characters";
  }
  const extra = Object.keys(event).filter((key) => !REPLY_SEEN_KEYS.includes(key) && event[key] !== null);
  return extra.length > 0 ? "reply.seen carries only item and stamp, not " + extra.slice(0, 3).join(", ") : null;
}

export function refusalOf(eventId: string, event: JsonObject): Rejection | null {
  if (event["event"] === EVENT.REPLY_SEEN) {
    const problem = replySeenProblem(event);
    if (problem !== null) return { event_id: eventId, code: "READ_MARK_REFUSED", reason: problem };
  }
  const record = event["record"];
  if (typeof record !== "object" || record === null) return null;
  const refusal = validateChoice(record) ?? validateRun(record);
  if (refusal === null) return null;
  return { event_id: eventId, code: refusal.code, reason: refusal.code + ": " + refusal.reason };
}
