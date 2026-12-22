/*
 * read-when: Changing a reference's path, fingerprint, ancestor trail or place among identical elements.
 */

import { classesOf, tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import type { ElementHop, Fingerprint, TwinOrdinal } from "./reference.ts";

const FINGERPRINT_DEPTH = 4;
const WHERE_DEPTH = 8;

export function pathIn(reading: PageReading, element: PageElement): string {
  const parts: string[] = [];
  let current = element;
  while (current !== reading.scope && current.parentElement) {
    parts.push(tagOf(current) + ":" + String(reading.tagOrdinal(current)));
    current = current.parentElement;
  }
  return tagOf(reading.scope) + ">" + parts.reverse().join(">");
}

function hopOf(element: PageElement): ElementHop {
  return { tag: tagOf(element), id: element.getAttribute("id") || null, classes: classesOf(element) };
}

export function fingerprintIn(reading: PageReading, element: PageElement): Fingerprint {
  const chain: ElementHop[] = [];
  let hop = element.parentElement;
  while (hop && chain.length < FINGERPRINT_DEPTH) {
    chain.push(hopOf(hop));
    if (hop === reading.scope) break;
    hop = hop.parentElement;
  }
  return {
    tag: tagOf(element),
    element_id: element.getAttribute("id") || null,
    classes: classesOf(element),
    chain,
    ordinal: reading.tagOrdinal(element)
  };
}

function hopName(element: PageElement): string {
  const { tag, id, classes } = hopOf(element);
  return tag + (id ? "#" + id : "") + classes.map((name) => "." + name).join("");
}

export function whereIn(reading: PageReading, element: PageElement): string {
  const hops = [hopName(element)];
  let hop = element === reading.scope ? null : element.parentElement;
  while (hop && hop !== reading.scope && hops.length < WHERE_DEPTH) {
    hops.push(hopName(hop));
    hop = hop.parentElement;
  }
  return hops.reverse().join(" > ");
}

export function twinOrdinalIn(reading: PageReading, element: PageElement): TwinOrdinal {
  const words = reading.words(element);
  const where = whereIn(reading, element);
  const twins = reading
    .withTag(tagOf(element))
    .filter((other) => other !== reading.scope && reading.words(other) === words && whereIn(reading, other) === where);
  return twins.length === 0 ? { index: 1, of: 1 } : { index: twins.indexOf(element) + 1 || 1, of: twins.length };
}
