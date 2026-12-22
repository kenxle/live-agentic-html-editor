/*
 * read-when: Changing the rule that decides whether an anchor match is safe to write to.
 */

import type { FailureCode } from "../../../contract/failures.ts";
import { normalizeText } from "../../../domain/text.ts";

export const MATCH = { EXACT: "exact", CONTAINS: "contains", STRUCTURE: "structure" } as const;
export type MatchKind = (typeof MATCH)[keyof typeof MATCH];

export const REASON = {
  UNIQUE: "unique",
  CONTEXT_ELIMINATED_RIVALS: "context_eliminated_rivals",
  NO_TEXT_MATCH: "no_text_match",
  AMBIGUOUS: "ambiguous",
  STRUCTURE_ONLY: "structure_only"
} as const;
export type BindReason = typeof REASON.UNIQUE | typeof REASON.CONTEXT_ELIMINATED_RIVALS;
export type RefuseReason = typeof REASON.NO_TEXT_MATCH | typeof REASON.AMBIGUOUS | typeof REASON.STRUCTURE_ONLY;

type AnchorRefusal = Extract<FailureCode, "ANCHOR_NO_TEXT_MATCH" | "ANCHOR_AMBIGUOUS" | "ANCHOR_STRUCTURE_ONLY">;

export const REASON_FAILURE_CODE: { readonly [R in RefuseReason]: AnchorRefusal } = {
  no_text_match: "ANCHOR_NO_TEXT_MATCH",
  ambiguous: "ANCHOR_AMBIGUOUS",
  structure_only: "ANCHOR_STRUCTURE_ONLY"
};

export interface Candidate<Key> {
  readonly key: Key;
  readonly match: MatchKind;
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly structure?: boolean;
  readonly heading?: boolean;
}

export interface ContextReference {
  readonly prefix?: string | null;
  readonly suffix?: string | null;
}

export interface Corroboration {
  readonly structure: boolean;
  readonly heading: boolean;
}

interface Tally {
  readonly considered: number;
  readonly survivors: number;
  readonly corroboration: Corroboration;
}

export type Verdict<Key> =
  | (Tally & { readonly bound: true; readonly key: Key; readonly reason: BindReason; readonly failureCode: null })
  | (Tally & { readonly bound: false; readonly key: null; readonly reason: RefuseReason; readonly failureCode: AnchorRefusal });

function isEligible(candidate: Candidate<unknown>): boolean {
  switch (candidate.match) {
    case "exact":
    case "contains":
      return true;
    case "structure":
      return false;
  }
}

interface Printable {
  toString(): string;
}

function isPrintable(value: unknown): value is Printable {
  return value !== null && value !== undefined;
}

function contextMatches(stored: unknown, found: unknown): boolean {
  if (!isPrintable(stored) || stored === "") return true;
  if (!isPrintable(found) || found === "") return false;
  const a = normalizeText(String(stored));
  const b = normalizeText(String(found));
  if (!a) return true;
  if (!b) return false;
  return a.includes(b) || b.includes(a);
}

function bind<Key>(winner: Candidate<Key>, reason: BindReason, considered: number): Verdict<Key> {
  return {
    bound: true,
    key: winner.key,
    reason,
    failureCode: null,
    considered,
    survivors: 1,
    corroboration: { structure: winner.structure === true, heading: winner.heading === true }
  };
}

function refuse<Key>(reason: RefuseReason, considered: number, survivors: number): Verdict<Key> {
  return {
    bound: false,
    key: null,
    reason,
    failureCode: REASON_FAILURE_CODE[reason],
    considered,
    survivors,
    corroboration: { structure: false, heading: false }
  };
}

export function selectUnique<Key>(
  candidates: readonly Candidate<Key>[],
  reference: ContextReference | null | undefined
): Verdict<Key> {
  const eligible = candidates.filter(isEligible);
  const [first, second] = eligible;
  if (first === undefined) return refuse(candidates.length > 0 ? REASON.STRUCTURE_ONLY : REASON.NO_TEXT_MATCH, 0, 0);
  if (second === undefined) return bind(first, REASON.UNIQUE, 1);
  const survivors = eligible.filter(
    (c) => contextMatches(reference?.prefix, c.prefix) && contextMatches(reference?.suffix, c.suffix)
  );
  const [winner, rival] = survivors;
  if (winner !== undefined && rival === undefined) return bind(winner, REASON.CONTEXT_ELIMINATED_RIVALS, eligible.length);
  return refuse(REASON.AMBIGUOUS, eligible.length, survivors.length);
}
