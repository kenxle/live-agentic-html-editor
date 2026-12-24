/*
 * read-when: Changing what a drain prints of one item, or how page text is kept apart from the reviewer's words.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { DATA_FIELDS, PROJECTED } from "../../domain/review-shape.ts";
import { normalizeText } from "../../domain/text.ts";

export const DRAIN_PAGE_KEY = "page";

const DROPPED_PAGE_FIELDS: readonly string[] = ["origin", "title", PROJECTED.REGION_LABEL];
const DROPPED_FIELDS: readonly string[] = ["agent_session_id", "card_first_created_at", "waiting_since"];
const AGENT_WORD_FIELDS: readonly string[] = ["text", "reason"];

export interface DrainLineOptions {
  readonly drain: boolean;
  readonly takenOverAt: string | null;
}

type Fields = Record<string, unknown>;

function without(value: JsonObject, fields: readonly string[]): Fields {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !fields.includes(key)));
}

function writtenBeforeTakeover(turn: unknown, takenOverAt: string | null): boolean {
  if (takenOverAt === null) return false;
  const takeover = Date.parse(takenOverAt);
  if (!Number.isFinite(takeover)) return false;
  const at = isJsonObject(turn) && typeof turn["at"] === "string" ? Date.parse(turn["at"]) : Number.NaN;
  return !Number.isFinite(at) || at < takeover;
}

function withoutAgentWords(line: Fields, takenOverAt: string | null): void {
  const thread = line["thread"];
  if (Array.isArray(thread)) {
    const rounds: readonly unknown[] = thread;
    line["thread"] = rounds.map((round, index) => {
      if (!isJsonObject(round)) return round;
      const agent = round["agent"];
      if (!isJsonObject(agent)) return round;
      const awaitingAnswer = index === rounds.length - 1 && agent["status"] === "question";
      if (awaitingAnswer || writtenBeforeTakeover(agent, takenOverAt)) return round;
      return { ...round, agent: without(agent, AGENT_WORD_FIELDS) };
    });
  }
  const reply = line["reply"];
  if (isJsonObject(reply) && !writtenBeforeTakeover(reply, takenOverAt)) line["reply"] = without(reply, AGENT_WORD_FIELDS);
}

function withoutRepeatedContext(context: unknown, quote: unknown): unknown {
  if (!isJsonObject(context) || typeof quote !== "string" || quote === "") return context;
  const held = normalizeText(quote);
  const out: Fields = { ...context };
  for (const side of ["prefix", "suffix"]) {
    const text = out[side];
    if (typeof text !== "string") continue;
    const normal = normalizeText(text);
    if (normal !== "" && held.includes(normal)) Reflect.deleteProperty(out, side);
  }
  return out;
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return isJsonObject(value) && Object.keys(value).length === 0;
}

function leanObject(value: JsonObject): Fields {
  const out: Fields = {};
  for (const [key, entry] of Object.entries(value)) {
    const kept = leanValue(entry);
    if (!isEmpty(kept)) out[key] = kept;
  }
  return out;
}

export function leanValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(leanValue);
  return isJsonObject(value) ? leanObject(value) : value;
}

function runWordsOnce(page: Fields): void {
  const blocks = page["new_blocks"];
  if (!Array.isArray(blocks) || blocks.length === 0) return;
  if (Object.hasOwn(page, "after_full")) page["after_full"] = null;
  if (Object.hasOwn(page, "after_html")) page["after_html"] = null;
  const history = page["after_history"];
  if (Array.isArray(history)) {
    page["after_history"] = history.map((entry: unknown) => ({
      ...(isJsonObject(entry) ? entry : {}),
      after: null,
      after_html: null
    }));
  }
}

export function drainLine(reviewId: string, item: object, options: DrainLineOptions): JsonObject {
  const line: Fields = { review: reviewId, ...item };
  const held = line[DRAIN_PAGE_KEY];
  const page: Fields = isJsonObject(held) ? { ...held } : {};
  for (const field of DATA_FIELDS) {
    if (!Object.hasOwn(line, field)) continue;
    page[field] = line[field];
    Reflect.deleteProperty(line, field);
  }
  runWordsOnce(page);
  for (const field of DROPPED_PAGE_FIELDS) Reflect.deleteProperty(page, field);
  for (const field of DROPPED_FIELDS) Reflect.deleteProperty(line, field);
  page["context"] = withoutRepeatedContext(page["context"], page["quote"]);
  line[DRAIN_PAGE_KEY] = page;
  if (options.drain) withoutAgentWords(line, options.takenOverAt);
  return leanObject(line);
}
