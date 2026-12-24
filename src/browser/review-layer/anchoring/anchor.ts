/*
 * read-when: A comment or edit lands on the wrong element, is refused as lost, or a refusal needs its reason changed.
 */

import { PLACEMENT } from "../../../contract/record.ts";
import type { FailureCode } from "../../../contract/failure-codes.ts";
import { normalizeText } from "../../../domain/text.ts";
import { CONTAINER_TAGS } from "./blocks.ts";
import { candidatesAmong, climbToTag, elementsHolding } from "./candidates.ts";
import { isInside } from "./page-element.ts";
import type { PageElement, TreeElement, TreeRoot } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import { scopeOf } from "./page-tree.ts";
import { pageReadingOf } from "./reading-session.ts";
import { readReference } from "./reference.ts";
import type { SavedChoice, SavedRegion } from "./reference.ts";
import { MATCH, selectUnique } from "./uniqueness.ts";
import type { BindReason, Candidate, RefuseReason } from "./uniqueness.ts";

export const STAMP_REASON: {
  readonly DUPLICATED: "two elements carry this id";
  readonly TEXT_MOVED: "the stamp points at different words";
} = { DUPLICATED: "two elements carry this id", TEXT_MOVED: "the stamp points at different words" };
export type StampReason = (typeof STAMP_REASON)[keyof typeof STAMP_REASON];
export type ContainerTag = (typeof CONTAINER_TAGS)[number];

export interface Tally {
  readonly considered: number;
  readonly survivors: number;
}
export interface Bound<E> extends Tally {
  readonly bound: true;
  readonly element: E;
  readonly failureCode: null;
}
export interface Refused extends Tally {
  readonly bound: false;
  readonly element: null;
  readonly failureCode: FailureCode;
}
export type Resolution<E> =
  | (Bound<E> & { readonly via: "choice"; readonly reason: `the group named ${string}` })
  | (Refused & {
      readonly via: "choice";
      readonly reason: `no group named ${string} is on this page` | `two groups on this page are named ${string}`;
    })
  | (Bound<E> & { readonly via: "container"; readonly reason: `the page's one ${ContainerTag}` })
  | (Refused & { readonly via: "container"; readonly reason: `no ${ContainerTag} on the page` | `more than one ${ContainerTag}` })
  | (Bound<E> & { readonly via: "stamp"; readonly reason: "stamp" })
  | (Refused & { readonly via: "stamp"; readonly reason: StampReason })
  | (Bound<E> & { readonly via: "words"; readonly reason: BindReason })
  | (Refused & { readonly via: "words"; readonly reason: RefuseReason });

export interface ResolveOptions {
  readonly placement?: string | null;
  readonly tagAfter?: string | null;
}

function containerTagOf(saved: SavedRegion, options: ResolveOptions | undefined): ContainerTag | null {
  if (options?.placement !== PLACEMENT.START_OF_CONTAINER) return null;
  const tag = saved.tag?.toLowerCase();
  return CONTAINER_TAGS.find((name) => name === tag) ?? null;
}

function chooseGroup<E>(saved: SavedChoice, found: readonly PageElement[], keep: (node: PageElement) => E | null): Resolution<E> {
  const [only, second] = found;
  const name = saved.name;
  const element = only && !second ? keep(only) : null;
  if (element) {
    return { bound: true, element, via: "choice", reason: `the group named ${name}`, failureCode: null, considered: 1, survivors: 1 };
  }
  return {
    bound: false,
    element: null,
    via: "choice",
    reason: second ? `two groups on this page are named ${name}` : `no group named ${name} is on this page`,
    failureCode: second ? "CHOICE_GROUP_TWICE" : "CHOICE_GROUP_GONE",
    considered: found.length,
    survivors: 0
  };
}

function chooseContainer<E>(tag: ContainerTag, found: readonly PageElement[], keep: (node: PageElement) => E | null): Resolution<E> {
  const [only, second] = found;
  const element = only && !second ? keep(only) : null;
  if (element) {
    return { bound: true, element, via: "container", reason: `the page's one ${tag}`, failureCode: null, considered: 1, survivors: 1 };
  }
  return {
    bound: false,
    element: null,
    via: "container",
    reason: second ? `more than one ${tag}` : `no ${tag} on the page`,
    failureCode: second ? "ANCHOR_AMBIGUOUS" : "ANCHOR_NO_TEXT_MATCH",
    considered: found.length,
    survivors: 0
  };
}

function refusedStamp<E>(reason: StampReason, considered: number): Resolution<E> {
  const failureCode = reason === STAMP_REASON.DUPLICATED ? "ANCHOR_AMBIGUOUS" : "ANCHOR_NO_TEXT_MATCH";
  return { bound: false, element: null, via: "stamp", reason, failureCode, considered, survivors: 0 };
}

function stillSays(reading: PageReading, element: PageElement, saved: SavedRegion): boolean {
  const { probe } = saved;
  if (probe.kind === "none") return true;
  const content = probe.kind === "words" ? reading.words(element) : reading.signature(element, probe.spelling);
  const now = normalizeText(content);
  return now !== "" && now.includes(probe.kind === "words" ? probe.words : probe.signature);
}

function byStamp<E>(reading: PageReading, saved: SavedRegion, keep: (node: PageElement) => E | null): Resolution<E> | null {
  const found = saved.stamp ? reading.withStamp(saved.stamp) : [];
  const [only, second] = found;
  if (!only) return null;
  if (second) return refusedStamp(STAMP_REASON.DUPLICATED, found.length);
  const element = stillSays(reading, only, saved) ? keep(only) : null;
  if (!element) return refusedStamp(STAMP_REASON.TEXT_MOVED, 1);
  return { bound: true, element, via: "stamp", reason: "stamp", failureCode: null, considered: 1, survivors: 1 };
}

function stillNamed(reading: PageReading, name: string): readonly Candidate<PageElement>[] {
  return reading
    .withAuthorName(name)
    .map((key) => ({ key, match: MATCH.STRUCTURE, prefix: null, suffix: null }));
}

function byWords<E>(
  reading: PageReading | null,
  saved: SavedRegion,
  options: ResolveOptions | undefined,
  keep: (node: PageElement) => E | null
): Resolution<E> {
  const { probe, attr } = saved;
  const holding = reading ? elementsHolding(reading, probe) : [];
  let candidates: readonly Candidate<PageElement>[] = [];
  if (reading && holding.length > 0) candidates = candidatesAmong(reading, holding, probe, saved);
  else if (reading && attr && probe.kind !== "none") candidates = stillNamed(reading, attr);
  const verdict = selectUnique(candidates, saved);
  const after = typeof options?.tagAfter === "string" ? options.tagAfter.toLowerCase() : "";
  const tags = new Set(saved.tag ? [saved.tag, after || saved.tag] : []);
  const element = verdict.bound && reading ? keep(climbToTag(reading, verdict.key, tags)) : null;
  if (verdict.bound && element) {
    return {
      bound: true,
      element,
      via: "words",
      reason: verdict.reason,
      failureCode: null,
      considered: verdict.considered,
      survivors: verdict.survivors
    };
  }
  return {
    bound: false,
    element: null,
    via: "words",
    reason: verdict.bound ? "no_text_match" : verdict.reason,
    failureCode: verdict.bound ? "ANCHOR_NO_TEXT_MATCH" : verdict.failureCode,
    considered: verdict.considered,
    survivors: verdict.bound ? 0 : verdict.survivors
  };
}

export function resolve<E extends PageElement>(
  stored: unknown,
  root: TreeRoot<E> | null | undefined,
  options?: ResolveOptions
): Resolution<E> {
  const saved = readReference(stored);
  const scope = scopeOf<E & TreeElement<E>>(root);
  const reading = scope ? pageReadingOf(scope) : null;
  const inPage = (node: PageElement): (E & TreeElement<E>) | null => (scope && isInside<E>(scope, node) ? node : null);
  if (saved.kind === "choice") {
    return chooseGroup<E>(saved, reading && saved.group ? reading.choiceGroups(saved.group) : [], inPage);
  }
  const container = containerTagOf(saved, options);
  if (container) return chooseContainer<E>(container, reading ? reading.withTag(container) : [], inPage);
  if (reading) {
    const stamped = byStamp<E>(reading, saved, inPage);
    if (stamped) return stamped;
  }
  return byWords<E>(reading, saved, options, inPage);
}
