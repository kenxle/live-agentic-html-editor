/*
 * read-when: A rebuilt block is not found again while it is being edited.
 */

import { AUTHOR_REGION_ATTR } from "../../../contract/markers.ts";

export interface KeyedElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}
export interface RegionKey {
  readonly attribute: string;
  readonly value: string;
  readonly selector: string;
  readonly minted: boolean;
}

export const MINTED_REGION_ATTRIBUTE = "data-lahe-region";

const PAGE_ATTRIBUTES = [AUTHOR_REGION_ATTR, "data-region", "id"] as const;

let mintedSoFar = 0;

function keyOf(attribute: string, value: string, minted: boolean): RegionKey {
  return { attribute, value, selector: "[" + attribute + '="' + value + '"]', minted };
}

export function regionKeyFor(element: KeyedElement): RegionKey {
  for (const attribute of PAGE_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (value && !value.includes('"')) return keyOf(attribute, value, false);
  }
  mintedSoFar += 1;
  const value = "r" + String(mintedSoFar) + "-" + String(Date.now());
  element.setAttribute(MINTED_REGION_ATTRIBUTE, value);
  return keyOf(MINTED_REGION_ATTRIBUTE, value, true);
}

export function findRegion<E>(key: RegionKey, doc: { querySelector(selector: string): E | null }): E | null {
  return doc.querySelector(key.selector);
}
