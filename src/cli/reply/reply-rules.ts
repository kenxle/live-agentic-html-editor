/*
 * read-when: Changing which reply lines lahe reply refuses to write.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { FIELD } from "../../contract/record.ts";
import type { Item } from "../../contract/record.ts";
import { REPLY_FIELD, REPLY_STATUS } from "../../contract/replies.ts";
import type { Suggestion } from "../../contract/replies.ts";
import { applySuggestions } from "../../domain/proofread.ts";
import type { SuggestionRefusal } from "../../domain/proofread.ts";
import { createEventLog } from "../../server/store/event-log.ts";
import { itemsFrom } from "../../server/store/review-fold.ts";
import { reviewJsonPath } from "../../server/store/state-dir.ts";
import { proofreadRule } from "./reply-args.ts";
import type { ReplyDraft, ReplyWhere } from "./reply-args.ts";

function isBlank(text: string | null): boolean {
  return text === null || text.trim() === "";
}

export function draftProblem(draft: ReplyDraft): string | null {
  const broken = proofreadRule(draft);
  if (broken !== null) return broken;
  if (draft.status === REPLY_STATUS.QUESTION && isBlank(draft.text)) {
    return "--status question needs --text: the question is what the reviewer answers, and --reason does not stand in for it";
  }
  if (draft.status === REPLY_STATUS.NOT_HANDLED && isBlank(draft.reason)) {
    return (
      "--status not_handled needs --reason, in words the reviewer will read, naming what you checked and what you found. " +
      'An item on the drain is the reviewer\'s current request whatever its card\'s age, so "this card is old" is not a reason.'
    );
  }
  if (draft.needsSee && !draft.text && !draft.reason) {
    return '--needs-see needs --text or --reason. The contract: "the flag counts only when the same line carries text or reason; flagging a reply with nothing in it sends the reviewer to a card that says nothing"';
  }
  return null;
}

function listIn(value: unknown, key: string): readonly unknown[] {
  const list = isJsonObject(value) ? value[key] : null;
  return Array.isArray(list) ? list : [];
}

function hasBlocks(item: JsonObject): item is JsonObject & Item {
  const blocks = listIn(item, FIELD.NEW_BLOCKS);
  return blocks.length > 0 && blocks.every((block) => isJsonObject(block) && typeof block["tag"] === "string" && typeof block["html"] === "string");
}

function refusalOf(item: Item, suggestions: readonly Suggestion[]): SuggestionRefusal | null {
  const applied = applySuggestions(item, suggestions);
  return "code" in applied ? applied : null;
}

function named(item: Item, suggestion: Suggestion): string[] {
  const refusal = refusalOf(item, [suggestion]);
  if (refusal === null) return [];
  const { block, from, to } = suggestion;
  const flag = "--suggest " + String(block) + " " + JSON.stringify(from) + " " + JSON.stringify(to);
  return [flag + ": " + refusal.code + ", " + refusal.reason.replace(/^suggestion 0/, "this suggestion")];
}

export function proofreadProblem(dir: string, review: string, draft: ReplyDraft): string | null {
  let projected: unknown;
  try {
    projected = JSON.parse(fs.readFileSync(reviewJsonPath(dir, review), "utf8"));
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return "--proofread reads the item from review.json, which could not be read: " + why;
  }
  const item = listIn(projected, "pages")
    .flatMap((page) => listIn(page, "items"))
    .filter(isJsonObject)
    .findLast((one) => one[FIELD.ID] === draft.item);
  if (item === undefined) return "no item " + JSON.stringify(draft.item) + " in review.json for review " + review;
  if (item[FIELD.REV] !== draft.rev) {
    return (
      "item " + draft.item + " is at rev " + String(item[FIELD.REV]) + " in review.json and you passed " + String(draft.rev) +
      "; suggestions name that revision's words, so re-read the item and answer its current rev"
    );
  }
  if (!hasBlocks(item)) return "item " + draft.item + " has no new_blocks, so there is nothing to proofread";
  const refused = draft.suggestions.flatMap((suggestion) => named(item, suggestion));
  if (refused.length > 0) return "refused " + refused.join("; ");
  const together = refusalOf(item, draft.suggestions);
  return together === null ? null : "the suggestions do not apply together: " + together.code + ", " + together.reason;
}

function itemsOnDisk(dir: string, review: string): readonly Item[] | null {
  try {
    const events = createEventLog({ dir }).read(review);
    return events.length === 0 ? null : itemsFrom(events);
  } catch {
    return null;
  }
}

export function revWarnings(dir: string, review: string, drafts: readonly Pick<ReplyDraft, "item" | "rev">[]): (string | null)[] {
  const items = itemsOnDisk(dir, review);
  return drafts.map((draft) => {
    if (items === null) return null;
    const found = items.find((item) => item.id === draft.item);
    if (found === undefined) {
      return "no item " + JSON.stringify(draft.item) + " in review " + review + " on disk; the fold will refuse this line";
    }
    if (typeof found.rev !== "number" || found.rev === draft.rev) return null;
    return (
      "item " + draft.item + " is at rev " + String(found.rev) + " and you passed " + String(draft.rev) +
      "; the fold refuses a stale rev, so re-read the item and answer its new rev"
    );
  });
}

export function replyLine(draft: ReplyDraft, agent: ReplyWhere["agent"]): JsonObject {
  return {
    [REPLY_FIELD.ITEM]: draft.item,
    [REPLY_FIELD.REV]: draft.rev,
    [REPLY_FIELD.STATUS]: draft.status,
    ...(agent === null ? {} : { [REPLY_FIELD.AGENT]: agent }),
    ...(draft.reason ? { [REPLY_FIELD.REASON]: draft.reason } : {}),
    ...(draft.text ? { [REPLY_FIELD.TEXT]: draft.text } : {}),
    ...(draft.files.length > 0 ? { [REPLY_FIELD.FILES]: draft.files } : {}),
    ...(draft.needsSee ? { [REPLY_FIELD.NEEDS_SEE]: true } : {}),
    ...(draft.proofread ? { [REPLY_FIELD.PROOFREAD]: true, [REPLY_FIELD.SUGGESTIONS]: draft.suggestions } : {})
  };
}
