/*
 * read-when: Changing what makes one element look like a saved one, or the reason a card gives for a guess.
 */

import { AUTHOR_REGION_ATTR } from "../../../contract/markers.ts";
import { normalizeText } from "../../../domain/text.ts";
import { sidesAt } from "./candidates.ts";
import { classesOf, tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import type { ElementHop } from "./reference.ts";
import type { SavedHop, SavedIdentity } from "./saved-identity.ts";

export type GuessReason =
  | "author region name"
  | "id"
  | "classes"
  | "parents"
  | "text before"
  | "text after"
  | "under the same heading"
  | "same kind of element";
export interface Look {
  readonly attr: string;
  readonly tag: string;
  readonly elementId: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly ElementHop[];
  readonly elements: readonly PageElement[];
}
export interface Likeness {
  readonly score: number;
  readonly reasons: readonly GuessReason[];
}

type Signal = readonly [GuessReason, number];

interface Grouped extends Look {
  readonly elements: PageElement[];
}
interface Kept {
  readonly looks: readonly Look[];
  readonly texts: Map<PageElement, string>;
}
interface Parents {
  readonly chain: readonly ElementHop[];
  readonly key: string;
}

const PARENT_LEVELS = 4;
const WEIGHT = {
  author: 100,
  id: 90,
  classes: 40,
  parents: 30,
  before: 15,
  after: 15,
  heading: 10,
  tag: 5
} as const;

export const TEXT_POINTS = 40 as const;

const readings = new WeakMap<PageReading, Kept>();

function group(reading: PageReading): readonly Look[] {
  const hops = new Map<PageElement, ElementHop>();
  const parentsOf = new Map<PageElement, Parents>();
  const looks = new Map<string, Grouped>();

  const hopOf = (element: PageElement): ElementHop => {
    const known = hops.get(element);
    if (known) return known;
    const made = { tag: tagOf(element), id: element.getAttribute("id") || null, classes: classesOf(element) };
    hops.set(element, made);
    return made;
  };

  const parents = (parent: PageElement): Parents => {
    const known = parentsOf.get(parent);
    if (known) return known;
    const chain: ElementHop[] = [];
    let hop: PageElement | null = parent;
    while (hop && chain.length < PARENT_LEVELS) {
      chain.push(hopOf(hop));
      hop = hop === reading.scope ? null : hop.parentElement;
    }
    const made = { chain, key: JSON.stringify(chain) };
    parentsOf.set(parent, made);
    return made;
  };

  for (const element of reading.elements()) {
    const attr = normalizeText(element.getAttribute(AUTHOR_REGION_ATTR) ?? "");
    const { tag, id, classes } = hopOf(element);
    const above = element.parentElement ? parents(element.parentElement) : { chain: [], key: "" };
    const key = JSON.stringify([attr, tag, id, classes]) + above.key;
    const look = looks.get(key);
    if (look) look.elements.push(element);
    else looks.set(key, { attr, tag, elementId: id, classes, chain: above.chain, elements: [element] });
  }
  return [...looks.values()];
}

function keptFor(reading: PageReading): Kept {
  const known = readings.get(reading);
  if (known) return known;
  const made = { looks: group(reading), texts: new Map<PageElement, string>() };
  readings.set(reading, made);
  return made;
}

export function looksOn(reading: PageReading): readonly Look[] {
  return keptFor(reading).looks;
}

export function textOf(reading: PageReading, element: PageElement): string {
  const { texts } = keptFor(reading);
  const known = texts.get(element);
  if (known !== undefined) return known;
  const read = normalizeText(element.textContent ?? "");
  texts.set(element, read);
  return read;
}

function shared(saved: readonly string[], found: readonly string[]): number {
  if (saved.length === 0 || found.length === 0) return 0;
  const both = saved.filter((name) => found.includes(name)).length;
  const either = saved.length + found.length - both;
  return either > 0 ? both / either : 0;
}

function parentsAlike(saved: readonly SavedHop[], found: readonly ElementHop[]): number {
  let sum = 0;
  saved.forEach((hop, level) => {
    const there = found[level];
    if (there && hop.tag === there.tag) sum += 0.5 + 0.5 * shared(hop.classes, there.classes);
  });
  return saved.length === 0 ? 0 : sum / saved.length;
}

function identitySignals(saved: SavedIdentity, look: Look): readonly Signal[] {
  return [
    ["author region name", saved.attr !== "" && saved.attr === look.attr ? WEIGHT.author : 0],
    ["id", saved.elementId !== null && saved.elementId === look.elementId ? WEIGHT.id : 0],
    ["classes", Math.round(WEIGHT.classes * shared(saved.classes, look.classes))],
    ["parents", Math.round(WEIGHT.parents * parentsAlike(saved.chain, look.chain))]
  ];
}

function tagPoints(saved: SavedIdentity, look: Look): number {
  return saved.tag === look.tag ? WEIGHT.tag : 0;
}

export function pointsOfLook(saved: SavedIdentity, look: Look): number {
  return identitySignals(saved, look).reduce((sum, [, points]) => sum + points, tagPoints(saved, look));
}

function agree(saved: string, found: string): boolean {
  const there = found.trim();
  return saved !== "" && there !== "" && (saved.includes(there) || there.includes(saved));
}

export function likenessOf(
  reading: PageReading,
  saved: SavedIdentity,
  look: Look,
  element: PageElement
): Likeness {
  const sides = sidesAt(reading, element, saved.context);
  const around: readonly Signal[] = [
    ["text before", agree(saved.wordsBefore, sides.before) ? WEIGHT.before : 0],
    ["text after", agree(saved.wordsAfter, sides.after) ? WEIGHT.after : 0],
    ["under the same heading", saved.heading !== null && saved.heading === reading.heading(element) ? WEIGHT.heading : 0]
  ];
  return {
    score: around.reduce((sum, [, points]) => sum + points, pointsOfLook(saved, look)),
    get reasons(): readonly GuessReason[] {
      const all: readonly Signal[] = [
        ...identitySignals(saved, look),
        ...around,
        ["same kind of element", tagPoints(saved, look)]
      ];
      return all.filter(([, points]) => points > 0).map(([reason]) => reason);
    }
  };
}
