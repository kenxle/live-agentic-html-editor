/*
 * read-when: A lost comment is shown at the wrong place, or at none when there is an obvious one.
 */

import { likenessOf, looksOn, pointsOfLook, textOf, TEXT_POINTS } from "./likeness.ts";
import type { GuessReason, Likeness } from "./likeness.ts";
import { pathIn } from "./identity.ts";
import { isInside } from "./page-element.ts";
import type { PageElement, TreeElement, TreeRoot } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import { scopeOf } from "./page-tree.ts";
import { pageReadingOf } from "./reading-session.ts";
import { readIdentity } from "./saved-identity.ts";
import type { SavedIdentity } from "./saved-identity.ts";

export type Guess<E> =
  | { readonly element: E; readonly via: "identity"; readonly reasons: readonly GuessReason[] }
  | { readonly element: E; readonly via: "position" }
  | { readonly element: null };

interface Scored {
  readonly element: PageElement;
  readonly likeness: Likeness;
}

const FLOOR = 55;
const MARGIN = 20;
const NO_GUESS: { readonly element: null } = { element: null };

function namesNothing(saved: SavedIdentity): boolean {
  const { attr, elementId, tag, classes, chain } = saved;
  return attr === "" && elementId === null && tag === null && classes.length === 0 && chain.length === 0;
}

function scoredOn(reading: PageReading, saved: SavedIdentity): readonly Scored[] {
  const looks = looksOn(reading).map((look) => ({ look, points: pointsOfLook(saved, look) }));
  const most = looks.reduce((best, { points }) => Math.max(best, points), 0);
  if (most < FLOOR - TEXT_POINTS) return [];
  const outOfReach = Math.max(FLOOR, most) - TEXT_POINTS - MARGIN;
  return looks
    .filter(({ points }) => points > outOfReach)
    .flatMap(({ look }) =>
      look.elements.map((element) => ({ element, likeness: likenessOf(reading, saved, look, element) }))
    );
}

function wasRemoved(reading: PageReading, saved: SavedIdentity, standing: PageElement): boolean {
  const text = textOf(reading, standing);
  return text !== "" && (text === saved.wordsBefore || text === saved.wordsAfter);
}

export function bestGuess<E extends PageElement>(stored: unknown, root: TreeRoot<E> | null | undefined): Guess<E> {
  const saved = readIdentity(stored);
  const scope = scopeOf<E & TreeElement<E>>(root);
  if (!scope || namesNothing(saved)) return NO_GUESS;
  const reading = pageReadingOf(scope);
  const scored = scoredOn(reading, saved);
  const top = scored.reduce((most, { likeness }) => Math.max(most, likeness.score), 0);
  if (top < FLOOR) return NO_GUESS;
  const rivals = scored.filter(({ likeness }) => top - likeness.score < MARGIN);
  const [only, second] = rivals;
  if (only && !second) {
    const { element, likeness } = only;
    return isInside<E>(scope, element) ? { element, via: "identity", reasons: likeness.reasons } : NO_GUESS;
  }
  const standing = rivals.find(({ element }) => pathIn(reading, element) === saved.path)?.element;
  if (!standing || wasRemoved(reading, saved, standing) || !isInside<E>(scope, standing)) return NO_GUESS;
  return { element: standing, via: "position" };
}
