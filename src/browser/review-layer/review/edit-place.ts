/*
 * read-when: A reworded or deleted paragraph is held as a conflict on another paragraph, or an edit is put into the wrong one.
 */

import { STAMP_ATTR } from "../../../contract/markers.ts";
import type { Item } from "../../../contract/record.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import { SHORT_BLOCK_WORDS } from "../../../domain/run-match.ts";
import { normalizeText } from "../../../domain/text.ts";
import { elementsHolding, elementsSaying, nearestInContext, standingInContext } from "../anchoring/exact-places.ts";
import type { Standing } from "../anchoring/exact-places.ts";
import { textAsCompared } from "../anchoring/kept-reading.ts";
import { readReference } from "../anchoring/reference.ts";
import { BRANCH, compare } from "./record-compare.ts";
import type { Branch } from "./record-compare.ts";
import { splitRegion } from "./split-region.ts";

export interface FoundByWords {
  readonly texts: readonly string[];
  readonly root: Document | Element | null;
  readonly places: () => readonly Element[];
}
export type EditPlace =
  | { readonly kind: "at"; readonly element: Element }
  | { readonly kind: "several"; readonly count: number }
  | { readonly kind: "nowhere" };

const NOWHERE: EditPlace = { kind: "nowhere" };
const MOST_PLACES = 50;
const BETWEEN_BOTH: ReadonlySet<Standing> = new Set(["between both", "between both, reworded"]);

function several(...places: readonly Element[]): EditPlace {
  return { kind: "several", count: new Set(places).size };
}

function branchAt(item: Item, element: Element): Branch {
  const { branch } = compare(item, { text: textAsCompared(element) });
  return branch === BRANCH.CONTENT_CHANGED && splitRegion(item, element) ? BRANCH.ALREADY_APPLIED : branch;
}

function holdsManyWordsOf(element: Element, texts: readonly string[]): boolean {
  const words = normalizeText(textAsCompared(element));
  return texts.some((text) => text.split(" ").length >= SHORT_BLOCK_WORDS && words.includes(text));
}

export function editPlace(item: Item, first: Element | null, { texts, root, places }: FoundByWords): EditPlace {
  const { ref } = item.region;
  const saved = readReference(ref);
  if (saved.kind === "choice") return NOWHERE;
  const standing = (element: Element): Standing => standingInContext<Element>(ref, element, root);
  const nearest = (elements: readonly Element[]): readonly Element[] => nearestInContext<Element>(ref, elements, root);
  const isBetweenBoth = (element: Element): boolean => BETWEEN_BOTH.has(standing(element));
  const fits = (element: Element): boolean => {
    const tag = element.tagName.toLowerCase();
    return (tag === saved.tag || isBlockTag(tag)) && branchAt(item, element) !== BRANCH.CONTENT_CHANGED;
  };
  const isOwnTwin = (element: Element, isAlone: boolean): boolean => {
    if (saved.twins === 1 || branchAt(item, element) === BRANCH.ALREADY_APPLIED) return true;
    return isAlone ? standing(element) === "between both" : isBetweenBoth(element);
  };
  const isStamped = saved.stamp !== null && first?.getAttribute(STAMP_ATTR) === saved.stamp;
  if (first && (isStamped || (standing(first) === "between both" && fits(first)))) return { kind: "at", element: first };

  const found = first ? places() : [];
  const saying = texts.flatMap((text) => elementsSaying<Element>(text, root, saved.tag));
  const fitting = [...new Set([...found, ...(saying.length > MOST_PLACES ? [] : saying)])].filter(fits);
  const [only, ...rivals] = nearest(fitting);
  if (only) {
    if (!isOwnTwin(only, fitting.length === 1)) return NOWHERE;
    if (rivals.length > 0) return several(only, ...rivals);
    return found.includes(only) || standing(only) !== "beside none" ? { kind: "at", element: only } : several(only, ...found);
  }

  if (saying.length > MOST_PLACES) return several(...saying);

  const holding = first ? found : texts.flatMap((text) => elementsHolding<Element>(text, root, saved.tag, MOST_PLACES + 1));
  if (holding.length > MOST_PLACES) return several(...holding);
  const changed = [...new Set(holding)].filter((element) => holdsManyWordsOf(element, texts) || isBetweenBoth(element));
  const [held, ...others] = nearest(changed);
  if (!held) return NOWHERE;
  return others.length > 0 ? several(held, ...others) : { kind: "at", element: held };
}
