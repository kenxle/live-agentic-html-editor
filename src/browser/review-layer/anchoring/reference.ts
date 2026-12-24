/*
 * read-when: Adding a field to a saved reference, or a record saved by an older version is not found.
 */

import { isChoiceToken } from "../../../contract/choice.ts";
import type { ChoiceToken } from "../../../contract/choice.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import { KIND } from "../../../contract/record.ts";
import { normalizeText } from "../../../domain/text.ts";
import { spellingOf } from "./signature.ts";
import type { SignatureSpelling } from "./signature.ts";

export const PROBE: { readonly TEXT: "text"; readonly ELEMENT: "element" } = { TEXT: "text", ELEMENT: "element" };
export type ProbeKind = (typeof PROBE)[keyof typeof PROBE];
export const NOT_UNIQUE: {
  readonly NOT_FOUND: "not_found_in_root";
  readonly SEVERAL: "not_unique_in_containing_block";
} = { NOT_FOUND: "not_found_in_root", SEVERAL: "not_unique_in_containing_block" };
export type NotUniqueReason = (typeof NOT_UNIQUE)[keyof typeof NOT_UNIQUE];

export interface ElementHop {
  readonly tag: string;
  readonly id: string | null;
  readonly classes: readonly string[];
}
export interface Fingerprint {
  readonly tag: string;
  readonly element_id: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly ElementHop[];
  readonly ordinal: number;
}
export interface TwinOrdinal {
  readonly index: number;
  readonly of: number;
}
export interface MintedFields {
  readonly id: string;
  readonly probe: string;
  readonly probe_kind: ProbeKind;
  readonly prefix: string;
  readonly suffix: string;
  readonly path: string;
  readonly heading: string | null;
  readonly attr: string | null;
  readonly minted_at: string;
  readonly stamp: string | null;
  readonly where: string;
  readonly ordinal: TwinOrdinal;
  readonly context_level: number;
  readonly fingerprint: Fingerprint;
  readonly ok: true;
  readonly failure: null;
}
export type MintedReference = MintedFields &
  (
    | { readonly text_unique: true; readonly not_unique_reason: null }
    | { readonly text_unique: false; readonly not_unique_reason: NotUniqueReason }
  );

export type SavedProbe =
  | { readonly kind: "none" }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "signature"; readonly signature: string; readonly spelling: SignatureSpelling };
export interface SavedChoice {
  readonly kind: "choice";
  readonly name: string;
  readonly group: ChoiceToken | null;
}
export interface SavedRegion {
  readonly kind: "region";
  readonly probe: SavedProbe;
  readonly stamp: string | null;
  readonly tag: string | null;
  readonly attr: string | null;
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly level: number;
  readonly twins: number;
}
export type SavedReference = SavedChoice | SavedRegion;

function textIn(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function probeIn(probe: unknown, kind: unknown): SavedProbe {
  const text = normalizeText(textIn(probe) ?? "");
  if (text === "") return { kind: "none" };
  if (kind === PROBE.ELEMENT) return { kind: "signature", signature: text, spelling: spellingOf(text) };
  return { kind: "words", words: text };
}

export function readReference(stored: unknown): SavedReference {
  const fields = isJsonObject(stored) ? stored : {};
  if (fields["kind"] === KIND.CHOICE) {
    const name = textIn(fields["group"]) ?? "";
    return { kind: "choice", name, group: isChoiceToken(name) ? name : null };
  }
  const fingerprint = fields["fingerprint"];
  const level = fields["context_level"];
  const ordinal = fields["ordinal"];
  const twins = isJsonObject(ordinal) ? ordinal["of"] : null;
  return {
    kind: "region",
    probe: probeIn(fields["probe"], fields["probe_kind"]),
    stamp: textIn(fields["stamp"]) || null,
    tag: (isJsonObject(fingerprint) ? textIn(fingerprint["tag"]) : null) || null,
    attr: textIn(fields["attr"]) || null,
    prefix: textIn(fields["prefix"]),
    suffix: textIn(fields["suffix"]),
    level: typeof level === "number" && level > 0 ? level : 0,
    twins: typeof twins === "number" && twins > 1 ? twins : 1
  };
}
