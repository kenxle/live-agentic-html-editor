/*
 * read-when: Changing what is saved about where a new comment or edit belongs.
 */

import { AUTHOR_REGION_ATTR, STAMP_ATTR } from "../../../contract/markers.ts";
import { normalizeText } from "../../../domain/text.ts";
import { candidatesAmong, climbToTag, elementsHolding } from "./candidates.ts";
import type { SavedContext } from "./candidates.ts";
import { fingerprintIn, pathIn, twinOrdinalIn, whereIn } from "./identity.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import type { PageReading, Sides } from "./page-reading.ts";
import { isDrawing, scopeFor } from "./page-tree.ts";
import { pageReadingOf } from "./reading-session.ts";
import { NOT_UNIQUE, PROBE, readReference } from "./reference.ts";
import type { MintedFields, MintedReference, NotUniqueReason, ProbeKind, SavedProbe } from "./reference.ts";
import { selectUnique } from "./uniqueness.ts";

export interface MintInput {
  readonly element: PageElement;
  readonly root?: PageRoot | null;
}

interface Kept {
  readonly context: SavedContext & { readonly prefix: string; readonly suffix: string };
  readonly unique: NotUniqueReason | null;
}

const ID_CHARS = 14;
const STAMP_CHARS = 10;

function stampOn(element: PageElement): string | null {
  const existing = element.getAttribute(STAMP_ATTR);
  if (existing) return existing;
  if (!element.setAttribute) return null;
  const stamp = "e" + Math.random().toString(36).slice(2, STAMP_CHARS);
  try {
    element.setAttribute(STAMP_ATTR, stamp);
  } catch {
    return null;
  }
  return stamp;
}

function probeOf(reading: PageReading, element: PageElement): { probe: string; kind: ProbeKind } {
  const words = isDrawing(element) ? "" : reading.words(element);
  if (words !== "") return { probe: words, kind: PROBE.TEXT };
  return { probe: reading.signature(element, "embedded"), kind: PROBE.ELEMENT };
}

function sidesWithin(reading: PageReading, ring: PageElement, depth: number): Sides {
  if (ring === reading.scope) return { before: "", after: "" };
  const { list, at, after } = reading.siblings(ring);
  const joined = (siblings: readonly PageElement[]): string =>
    normalizeText(siblings.map((sibling) => reading.words(sibling)).join(" "));
  return { before: joined(list.slice(Math.max(0, at - depth), at)), after: joined(list.slice(after, after + depth)) };
}

function widen(reading: PageReading, element: PageElement, saved: SavedProbe): Kept {
  const holding = elementsHolding(reading, saved);
  const tags = new Set([tagOf(element)]);
  const reachable = holding.some((candidate) => climbToTag(reading, candidate, tags) === element);
  const rings = reading.rings(element);
  for (let level = 0; reachable && level < rings.length; level += 1) {
    const ring = rings[level] ?? element;
    const { list, at, after } = reading.siblings(ring);
    const widest = ring === reading.scope ? 0 : Math.max(at, list.length - after);
    let survivors = -1;
    for (let depth = 1; depth <= Math.max(1, widest); depth += 1) {
      const { before, after: following } = sidesWithin(reading, ring, depth);
      const context = { level, prefix: before, suffix: following };
      const verdict = selectUnique(candidatesAmong(reading, holding, saved, context), context);
      if (verdict.bound && climbToTag(reading, verdict.key, tags) === element) return { context, unique: null };
      if (survivors !== -1 && verdict.survivors >= survivors) break;
      survivors = verdict.survivors;
    }
  }
  const nearest = sidesWithin(reading, rings[0] ?? element, 1);
  return {
    context: { level: 0, prefix: nearest.before, suffix: nearest.after },
    unique: holding.length > 1 ? NOT_UNIQUE.SEVERAL : NOT_UNIQUE.NOT_FOUND
  };
}

export function mint({ element, root }: MintInput): MintedReference {
  const stamp = stampOn(element);
  const reading = pageReadingOf(scopeFor(element, root));
  const { probe, kind } = probeOf(reading, element);
  const saved = readReference({ probe, probe_kind: kind });
  const { context, unique } = widen(reading, element, saved.kind === "region" ? saved.probe : { kind: "none" });
  const fields: Omit<MintedFields, "context_level" | "fingerprint" | "ok" | "failure"> = {
    id: "ref_" + Math.random().toString(16).slice(2, ID_CHARS),
    probe,
    probe_kind: kind,
    prefix: context.prefix,
    suffix: context.suffix,
    path: pathIn(reading, element),
    heading: reading.heading(element),
    attr: element.getAttribute(AUTHOR_REGION_ATTR),
    minted_at: new Date().toISOString(),
    stamp,
    where: whereIn(reading, element),
    ordinal: twinOrdinalIn(reading, element)
  };
  const rest = {
    context_level: context.level,
    fingerprint: fingerprintIn(reading, element),
    ok: true,
    failure: null
  } as const;
  return unique === null
    ? { ...fields, text_unique: true, not_unique_reason: null, ...rest }
    : { ...fields, text_unique: false, not_unique_reason: unique, ...rest };
}
