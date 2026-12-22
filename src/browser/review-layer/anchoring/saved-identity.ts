/*
 * read-when: A guess reads a new field of a stored reference, or fails on an old record.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import { normalizeText } from "../../../domain/text.ts";
import type { SavedContext } from "./candidates.ts";

export interface SavedHop {
  readonly tag: string | null;
  readonly classes: readonly string[];
}
export interface SavedIdentity {
  readonly attr: string;
  readonly elementId: string | null;
  readonly tag: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly SavedHop[];
  readonly path: string | null;
  readonly heading: string | null;
  readonly context: SavedContext;
  readonly wordsBefore: string;
  readonly wordsAfter: string;
}

function textIn(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function classesIn(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
}

function hopIn(value: unknown): SavedHop {
  const fields: JsonObject = isJsonObject(value) ? value : {};
  return { tag: textIn(fields["tag"]), classes: classesIn(fields["classes"]) };
}

export function readIdentity(stored: unknown): SavedIdentity {
  const fields: JsonObject = isJsonObject(stored) ? stored : {};
  const fingerprint = fields["fingerprint"];
  const print: JsonObject = isJsonObject(fingerprint) ? fingerprint : {};
  const chain = print["chain"];
  const level = fields["context_level"];
  const prefix = textIn(fields["prefix"]);
  const suffix = textIn(fields["suffix"]);
  return {
    attr: normalizeText(textIn(fields["attr"]) ?? ""),
    elementId: textIn(print["element_id"]),
    tag: textIn(print["tag"]),
    classes: classesIn(print["classes"]),
    chain: Array.isArray(chain) ? chain.map(hopIn) : [],
    path: textIn(fields["path"]),
    heading: textIn(fields["heading"]),
    context: { prefix, suffix, level: typeof level === "number" && level > 0 ? level : 0 },
    wordsBefore: normalizeText(prefix ?? ""),
    wordsAfter: normalizeText(suffix ?? "")
  };
}
