/*
 * read-when: Changing what lahe reply --batch accepts on stdin.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import { REPLY_STATUSES } from "../../contract/replies.ts";
import type { Suggestion } from "../../contract/replies.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import { replyStatus } from "./reply-args.ts";
import type { ReplyDraft } from "./reply-args.ts";

export type ParsedBatch =
  | { readonly state: "ok"; readonly drafts: readonly ReplyDraft[] }
  | { readonly state: "bad"; readonly why: string };

const ENTRY_KEYS: readonly string[] = ["item", "rev", "status", "text", "reason", "files", "needs_see", "proofread", "suggest"];
const SUGGEST_SHAPE = "each suggest entry must be [block, from, to]: a whole number from 0, then two strings";

export function entryName(item: unknown, index: number): string {
  return "entry " + String(index + 1) + (typeof item === "string" && item !== "" ? " (item " + item + ")" : "");
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function suggestionFrom(entry: unknown): Suggestion | null {
  if (!isList(entry) || entry.length !== 3) return null;
  const [block, from, to] = entry;
  if (typeof block !== "number" || !Number.isInteger(block) || block < 0) return null;
  return typeof from === "string" && typeof to === "string" ? { block, from, to } : null;
}

function suggestionsFrom(given: unknown): readonly Suggestion[] | string {
  if (given === undefined) return [];
  if (!Array.isArray(given)) return "suggest must be a list of [block, from, to]";
  const found = given.map(suggestionFrom).filter((one) => one !== null);
  return found.length === given.length ? found : SUGGEST_SHAPE;
}

function filesFrom(given: unknown): readonly string[] | null {
  if (given === undefined) return [];
  if (!Array.isArray(given)) return null;
  const paths = given.filter((file: unknown) => typeof file === "string" && file.trim() !== "");
  return paths.length === given.length ? paths : null;
}

function draftFrom(entry: unknown): ReplyDraft | string {
  if (!isJsonObject(entry)) return "must be a JSON object";
  const unknown = Object.keys(entry).find((key) => !ENTRY_KEYS.includes(key));
  if (unknown !== undefined) return "has an unknown field " + JSON.stringify(unknown) + "; the fields are " + ENTRY_KEYS.join(", ");
  const { item, rev, text, reason, needs_see: needsSee, proofread } = entry;
  if (typeof item !== "string" || item === "") return "item is required, as review.json or lahe status prints it";
  if (!isSafeId(item)) return "item must be an item id as review.json prints it: " + String(SAFE_ID);
  if (typeof rev !== "number" || !Number.isInteger(rev)) {
    return "rev is required and must be an integer (a number, not a string), got " + JSON.stringify(rev);
  }
  const status = replyStatus(entry["status"]);
  if (status === null) {
    return "status must be one of " + REPLY_STATUSES.join(", ") + ", got " + JSON.stringify(entry["status"]);
  }
  if (text !== undefined && typeof text !== "string") return "text must be a string";
  if (reason !== undefined && typeof reason !== "string") return "reason must be a string";
  const files = filesFrom(entry["files"]);
  if (files === null) return "files must be a list of paths";
  if (needsSee !== undefined && typeof needsSee !== "boolean") return "needs_see must be true or false";
  if (proofread !== undefined && typeof proofread !== "boolean") return "proofread must be true or false";
  const suggestions = suggestionsFrom(entry["suggest"]);
  if (typeof suggestions === "string") return suggestions;
  return {
    item,
    rev,
    status,
    text: text ?? null,
    reason: reason ?? null,
    files,
    needsSee: needsSee === true,
    proofread: proofread === true,
    suggestions
  };
}

function bad(why: string): ParsedBatch {
  return { state: "bad", why };
}

export function parseBatch(text: string, problem: (draft: ReplyDraft) => string | null): ParsedBatch {
  if (text.trim() === "") return bad("--batch read nothing from stdin; it needs a JSON array of replies");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return bad(
      "stdin is not valid JSON (" + why + "). A line break inside a string must be written \\n; --batch refuses a raw one rather than splitting it"
    );
  }
  if (!Array.isArray(parsed)) return bad("stdin must be a JSON array of replies, got " + (parsed === null ? "null" : typeof parsed));
  if (parsed.length === 0) return bad("the batch is empty; there is nothing to write");
  const drafts: ReplyDraft[] = [];
  for (const [index, given] of parsed.entries()) {
    const entry: unknown = given;
    const draft = draftFrom(entry);
    const why = typeof draft === "string" ? draft : problem(draft);
    if (typeof draft === "string" || why !== null) {
      return bad(entryName(isJsonObject(entry) ? entry["item"] : null, index) + ": " + String(why));
    }
    drafts.push(draft);
  }
  return { state: "ok", drafts };
}
