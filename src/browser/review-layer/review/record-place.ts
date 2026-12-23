/*
 * read-when: A record is found at the wrong place, or not found when it is there.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import { KIND } from "../../../contract/record.ts";
import type { Item, RegionRef } from "../../../contract/record.ts";
import { acceptedPageTexts } from "../../../domain/accepted-page-texts.ts";
import { savedWords } from "../../../domain/block-text.ts";
import { comparisonFields, priorAfters } from "../../../domain/item-revisions.ts";
import { anchorTagOf } from "../../../domain/run-record.ts";
import { paintQuoteOf } from "../../../domain/subject.ts";
import { normalizeText } from "../../../domain/text.ts";
import { STAMP_REASON, resolve } from "../anchoring/anchor.ts";
import type { Resolution, ResolveOptions } from "../anchoring/anchor.ts";
import { findByStamp } from "../anchoring/element-readers.ts";
import { scopeOf } from "../anchoring/page-tree.ts";
import { pageStampOf } from "../anchoring/kept-reading.ts";
import { refusesWholeElement } from "../protection/whole-paint.ts";
import { createBindings } from "./bindings.ts";
import type { Bindings } from "./bindings.ts";
import { createRecordMemory } from "./record-memory.ts";
import type { Replaying } from "./replay-context.ts";

export type Refusal = Extract<Resolution<Element>, { readonly bound: false }>;
export interface CertainPlace {
  readonly kind: "certain";
  readonly element: Element;
}
export type Place = CertainPlace | { readonly kind: "refused"; readonly refusal: Refusal } | { readonly kind: "no reference" };

export const bindings: Bindings<Element> = createBindings<Element>();

function certain(element: Element): CertainPlace {
  return { kind: "certain", element };
}

function textsOf(item: Item, ref: RegionRef): readonly string[] {
  const fields = comparisonFields(item);
  const saved = [item[fields.after], item.after, item[fields.before], item.before, ...priorAfters(item, fields.after)];
  const probe = isJsonObject(ref) ? ref["probe"] : null;
  const texts = [
    ...saved.map((value) => savedWords(value ?? "")),
    ...acceptedPageTexts(item),
    typeof probe === "string" ? probe : ""
  ].map(normalizeText);
  return [...new Set(texts)].filter((text) => text !== "");
}

const places = createRecordMemory<Place>();

function remembered(item: Item, on: Replaying, options: ResolveOptions | undefined, find: () => Place): Place {
  const stamp = pageStampOf(on.root);
  const basis = stamp && [on.wordingOf(item), on.root, stamp.places, options?.placement ?? null, options?.tagAfter ?? null];
  return places.recall(item.id, basis, find);
}

export function endPlacesPass(): void {
  places.endPass();
}

export function placeOf(item: Item, on: Replaying, options?: ResolveOptions): Place {
  return remembered(item, on, options, () => findPlace(item, on, options));
}

export function placesOf(item: Item, on: Pick<Replaying, "root">, options?: ResolveOptions): readonly CertainPlace[] {
  const { ref } = item.region;
  if (!ref) return [];
  const found = textsOf(item, ref).map((probe) => resolve<Element>({ ...ref, probe }, on.root, options).element);
  return [...new Set(found)].flatMap((element) => (element ? [certain(element)] : []));
}

export function findPlace(item: Item, on: Pick<Replaying, "root">, options?: ResolveOptions): Place {
  const { ref } = item.region;
  if (!ref) return { kind: "no reference" };
  let refusal: Refusal | null = null;
  for (const probe of textsOf(item, ref)) {
    const found = resolve<Element>({ ...ref, probe }, on.root, options);
    if (found.bound) return certain(found.element);
    if (!refusal || (found.reason === "ambiguous" && refusal.reason !== "ambiguous")) refusal = found;
  }
  if (refusal) return { kind: "refused", refusal };
  const found = resolve<Element>(ref, on.root, options);
  return found.bound ? certain(found.element) : { kind: "refused", refusal: found };
}

export function groupOf(item: Item, on: Replaying): Place {
  return remembered(item, on, undefined, () => findGroup(item, on));
}

function findGroup(item: Item, on: Replaying): Place {
  const { ref } = item.region;
  if (!ref) return { kind: "no reference" };
  const found = resolve<Element>(ref, on.root);
  return found.bound ? certain(found.element) : { kind: "refused", refusal: found };
}

export function committedPlace(item: Item, on: Replaying): CertainPlace | null {
  const element = on.element ?? (on.commit?.item === item.id ? on.commit.element : null);
  return element ? certain(element) : null;
}

export function boundPlace(item: Item): CertainPlace | null {
  const element = bindings.live(item.id);
  return element ? certain(element) : null;
}

export function stampedPlace(item: Item, refusal: Refusal, on: Replaying): CertainPlace | null {
  const stamp = item.region.ref?.stamp;
  if (!stamp || (item.kind !== KIND.COMMENT && item.kind !== KIND.NOTE)) return null;
  if (refusal.via !== "stamp" || refusal.reason !== STAMP_REASON.TEXT_MOVED) return null;
  const scope = scopeOf<Element>(on.root);
  const [only, second] = scope ? findByStamp<Element>(scope, stamp) : [];
  if (!only || second || refusesWholeElement(only, paintQuoteOf(item))) return null;
  return certain(only);
}

export function containerPlace(item: Item, on: Replaying): CertainPlace | null {
  const body = on.document?.body ?? null;
  const tag = anchorTagOf(item);
  const root = scopeOf<Element>(on.root);
  if (tag === "body") return body && certain(body);
  if (root?.tagName.toLowerCase() === "main") return certain(root);
  const [main, another] = root?.getElementsByTagName("main") ?? [];
  if (main) return another ? null : certain(main);
  return body && tag !== "main" ? certain(body) : null;
}

export function movedTo(place: CertainPlace, element: Element): CertainPlace {
  return { ...place, element };
}
