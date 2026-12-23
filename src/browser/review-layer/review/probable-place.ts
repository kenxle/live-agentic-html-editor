/*
 * read-when: A lost comment's guess is wrong, missing, or made too often.
 */

import { isToolNode } from "../../../contract/markers.ts";
import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { paintQuoteOf } from "../../../domain/subject.ts";
import { normalizeText } from "../../../domain/text.ts";
import { isContainerAnchor } from "../anchoring/blocks.ts";
import { bestGuess } from "../anchoring/pointing.ts";
import type { Guess } from "../anchoring/pointing.ts";
import { NAME } from "../protection/highlight-names.ts";
import type { HighlightName } from "../protection/highlight-names.ts";
import { shared } from "../protection/highlight.ts";
import type { Highlights } from "../protection/highlight.ts";
import { refusesWholeElement } from "../protection/whole-paint.ts";
import type { PageChanges } from "./page-changes.ts";
import { counters } from "./replay-context.ts";
import type { Replaying } from "./replay-context.ts";
import { runAnchorView } from "./run-view.ts";
import { blockHolding } from "./swappable-block.ts";

export interface ProbablePlace {
  readonly kind: "probable";
  readonly element: Element;
  readonly reason: string;
  readonly wholeSection: boolean;
}
interface Remembered<T> {
  readonly version: number | null;
  readonly ref: string;
  readonly found: T;
}

export const PROBABLE_NOTICE = "probable";

const guesses = new Map<string, Remembered<ProbablePlace | null>>();
const runAnchors = new Map<string, Remembered<Element | null>>();

export function isGuessable(item: Item): boolean {
  return item.kind === KIND.COMMENT || item.kind === KIND.NOTE;
}

export function probableReason(guess: Extract<Guess<Element>, { readonly via: string }>, wholeSection: boolean): string {
  if (wholeSection) return "somewhere in this section, words changed";
  if (guess.via === "position") return "same place, words changed";
  const reasons = guess.reasons.slice(0, 2);
  return reasons.length === 0 ? "closest match on the page" : reasons.join(" and ") + " match, words changed";
}

function highlightsOn(on: Replaying): Highlights | null {
  return on.highlights ?? (shared.supported() ? shared : null);
}

function paint(item: Item, element: Element, name: HighlightName, on: Replaying): void {
  const range = on.document?.createRange();
  range?.selectNodeContents(element);
  if (range) highlightsOn(on)?.paint(item.id, range, name, paintQuoteOf(item));
}

export function paintCertain(item: Item, element: Element, on: Replaying): void {
  if (isGuessable(item) && !isPainted(item.id, on)) paint(item, element, NAME.COMMENT, on);
}

function isPainted(id: string, on: Replaying): boolean {
  const highlights = highlightsOn(on);
  return highlights !== null && "rangeFor" in highlights && highlights.rangeFor(id) !== null;
}

function askGuess(item: Item, on: Replaying): Guess<Element> {
  const { ref } = item.region;
  return on.pointing ? on.pointing.bestGuess(ref, on.root) : bestGuess<Element>(ref, on.root);
}

function stillHolds<T>(known: Remembered<T> | undefined, item: Item, changes: PageChanges | null): known is Remembered<T> {
  if (!known || !changes || known.version !== changes.version()) return false;
  return known.ref === JSON.stringify(item.region.ref);
}

function remember<T>(item: Item, changes: PageChanges | null, found: T): Remembered<T> {
  return { version: changes?.version() ?? null, ref: JSON.stringify(item.region.ref), found };
}

function isShown(id: string, place: ProbablePlace, on: Replaying): boolean {
  if (place.wholeSection) return true;
  const highlights = highlightsOn(on);
  return highlights === null || !("rangeFor" in highlights) || highlights.rangeFor(id) !== null;
}

function show(item: Item, place: ProbablePlace, on: Replaying): void {
  if (place.wholeSection) highlightsOn(on)?.clear(item.id);
  else paint(item, place.element, NAME.PROBABLE, on);
}

export function pointAt(item: Item, on: Replaying, changes: PageChanges | null): ProbablePlace | null {
  if (!isGuessable(item) || !item.region.ref) return null;
  const known = guesses.get(item.id);
  if (stillHolds(known, item, changes) && known.found?.element.isConnected !== false) {
    if (known.found && !isShown(item.id, known.found, on)) show(item, known.found, on);
    return known.found;
  }
  const guess = askGuess(item, on);
  if (!guess.element) {
    forgetGuess(item, null, on);
    guesses.set(item.id, remember(item, changes, null));
    return null;
  }
  const { element } = guess;
  const wholeSection = refusesWholeElement(element, paintQuoteOf(item));
  const place: ProbablePlace = { kind: "probable", element, reason: probableReason(guess, wholeSection), wholeSection };
  if (known?.found?.element !== element) counters.regionsProbable += 1;
  guesses.set(item.id, remember(item, changes, place));
  show(item, place, on);
  if (known?.found?.reason !== place.reason) on.cards?.setCardNotice?.(item.id, PROBABLE_NOTICE + ": " + place.reason);
  return place;
}

export function forgetGuess(item: Item, found: Element | null, on: Replaying): void {
  const standing = guesses.get(item.id)?.found;
  guesses.delete(item.id);
  runAnchors.delete(item.id);
  if (!standing) return;
  counters.regionsProbableCleared += 1;
  on.cards?.setCardNotice?.(item.id, null);
  if (found) paint(item, found, NAME.COMMENT, on);
  else highlightsOn(on)?.clear(item.id);
}

export function letGoOfGuess(id: string): void {
  guesses.delete(id);
  runAnchors.delete(id);
}

export function probableElement(id: string): Element | null {
  const element = guesses.get(id)?.found?.element;
  return element?.isConnected ? element : null;
}

export function guessedIds(): readonly string[] {
  return [...new Set([...guesses.keys(), ...runAnchors.keys()])];
}

export function isGuessedRunAnchor(id: string, element: Element): boolean {
  return runAnchors.get(id)?.found === element;
}

function mayAskAbout(block: Element, item: Item): boolean {
  if (!block.isConnected || isToolNode(block) || isContainerAnchor(block) || normalizeText(block.textContent) === "") return false;
  return !refusesWholeElement(block, runAnchorView(item).after);
}

export function guessedRunAnchor(item: Item, on: Replaying, changes: PageChanges | null): Element | null {
  const known = runAnchors.get(item.id);
  if (stillHolds(known, item, changes) && known.found?.isConnected !== false) return known.found;
  const picked = item.region.ref ? askGuess(item, on).element : null;
  const block = picked && (blockHolding(picked) ?? picked);
  const found = block && mayAskAbout(block, item) ? block : null;
  runAnchors.set(item.id, remember(item, changes, found));
  return found;
}
