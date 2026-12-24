/*
 * read-when: A search needs every element that says some words exactly, or one of several found places by the saved neighbours.
 */

import { normalizeText } from "../../../domain/text.ts";
import { candidatesAmong, climbToTag, ringSides } from "./candidates.ts";
import { isInside } from "./page-element.ts";
import type { PageElement, TreeElement, TreeRoot } from "./page-element.ts";
import { scopeOf } from "./page-tree.ts";
import { pageReadingOf } from "./reading-session.ts";
import { readReference } from "./reference.ts";
import { contextMatches, selectUnique } from "./uniqueness.ts";

const STANDINGS = ["between both", "between both, reworded", "beside one", "beside none"] as const;
export type Standing = (typeof STANDINGS)[number];

export function onlyOneInContext<E extends PageElement>(
  stored: unknown,
  elements: readonly E[],
  root: TreeRoot<E> | null | undefined
): E | null {
  const saved = readReference(stored);
  const scope = scopeOf<E & TreeElement<E>>(root);
  if (!scope || saved.kind === "choice") return null;
  const verdict = selectUnique(candidatesAmong(pageReadingOf(scope), elements, saved.probe, saved), saved);
  return elements.find((element) => element === verdict.key) ?? null;
}

export function standingInContext<E extends PageElement>(stored: unknown, element: E, root: TreeRoot<E> | null | undefined): Standing {
  const saved = readReference(stored);
  const scope = scopeOf<E & TreeElement<E>>(root);
  if (!scope || saved.kind === "choice") return "beside none";
  const { before, after } = ringSides(pageReadingOf(scope), element, saved.level);
  const prefix = normalizeText(saved.prefix ?? "");
  const suffix = normalizeText(saved.suffix ?? "");
  const near = {
    before: prefix === "" ? before : before.slice(-prefix.length),
    after: suffix === "" ? after : after.slice(0, suffix.length)
  };
  const isAfterPrefix = near.before === prefix;
  const isBeforeSuffix = near.after === suffix;
  if (isAfterPrefix && isBeforeSuffix) return "between both";
  if (contextMatches(prefix, near.before) && contextMatches(suffix, near.after)) return "between both, reworded";
  return (isAfterPrefix && prefix !== "") || (isBeforeSuffix && suffix !== "") ? "beside one" : "beside none";
}

export function nearestInContext<E extends PageElement>(
  stored: unknown,
  elements: readonly E[],
  root: TreeRoot<E> | null | undefined
): readonly E[] {
  const standings = Map.groupBy(elements, (element) => standingInContext<E>(stored, element, root));
  const nearest = STANDINGS.find((standing) => standings.has(standing));
  return (nearest && standings.get(nearest)) ?? [];
}

function wholeElements<E extends PageElement>(
  text: string,
  root: TreeRoot<E> | null | undefined,
  tag: string | null,
  pick: (holding: readonly PageElement[], saysAll: (element: PageElement) => boolean) => readonly PageElement[]
): readonly E[] {
  const words = normalizeText(text);
  const scope = scopeOf<E & TreeElement<E>>(root);
  if (!scope || words === "") return [];
  const reading = pageReadingOf(scope);
  const tags = new Set(tag ? [tag] : []);
  return pick(reading.innermostWithWords(words), (element) => reading.words(element) === words).flatMap((element) => {
    const whole = climbToTag(reading, element, tags);
    return isInside<E>(scope, whole) ? [whole] : [];
  });
}

export function elementsSaying<E extends PageElement>(
  text: string,
  root: TreeRoot<E> | null | undefined,
  tag: string | null = null
): readonly E[] {
  return wholeElements<E>(text, root, tag, (holding, saysAll) => holding.filter(saysAll));
}

export function elementsHolding<E extends PageElement>(
  text: string,
  root: TreeRoot<E> | null | undefined,
  tag: string | null,
  most: number
): readonly E[] {
  return wholeElements<E>(text, root, tag, (holding) => holding.slice(0, most));
}
