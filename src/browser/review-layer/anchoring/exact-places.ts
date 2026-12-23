/*
 * read-when: A search needs every element that says some words exactly, or one of several found places by the saved neighbours.
 */

import { normalizeText } from "../../../domain/text.ts";
import { candidatesAmong } from "./candidates.ts";
import { isInside } from "./page-element.ts";
import type { PageElement, TreeElement, TreeRoot } from "./page-element.ts";
import { scopeOf } from "./page-tree.ts";
import { pageReadingOf } from "./reading-session.ts";
import { readReference } from "./reference.ts";
import { selectUnique } from "./uniqueness.ts";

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

export function elementsSaying<E extends PageElement>(text: string, root: TreeRoot<E> | null | undefined): readonly E[] {
  const words = normalizeText(text);
  const scope = scopeOf<E & TreeElement<E>>(root);
  if (!scope || words === "") return [];
  const reading = pageReadingOf(scope);
  const saying = reading.innermostWithWords(words).filter((element) => reading.words(element) === words);
  return saying.flatMap((element) => (isInside<E>(scope, element) ? [element] : []));
}
