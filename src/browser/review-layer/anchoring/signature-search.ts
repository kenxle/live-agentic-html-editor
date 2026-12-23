/*
 * read-when: A comment on an image or a drawing is searched for slowly, or binds to the element around it.
 */

import type { PageElement } from "./page-element.ts";
import type { SignatureSpelling } from "./signature.ts";

export interface SignatureSearch {
  readonly innermostWith: (signature: string, spelling: SignatureSpelling) => readonly PageElement[];
}
interface Joined {
  readonly text: string;
  readonly elements: readonly PageElement[];
  readonly ends: readonly number[];
}

const NEVER_IN_A_SIGNATURE = "\u0000";

function contains(outer: PageElement, inner: PageElement): boolean {
  let current = inner.parentElement;
  while (current) {
    if (current === outer) return true;
    current = current.parentElement;
  }
  return false;
}

function holderAt({ ends }: Joined, position: number): number {
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((ends[middle] ?? 0) > position) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function createSignatures(
  elements: readonly PageElement[],
  signatureOf: (element: PageElement, spelling: SignatureSpelling) => string
): SignatureSearch {
  const joined = new Map<SignatureSpelling, Joined>();

  const join = (spelling: SignatureSpelling): Joined => {
    const known = joined.get(spelling);
    if (known) return known;
    const said = elements.map((element) => ({ element, signature: signatureOf(element, spelling) })).filter(({ signature }) => signature !== "");
    let length = 0;
    const made = {
      text: said.map(({ signature }) => signature + NEVER_IN_A_SIGNATURE).join(""),
      elements: said.map(({ element }) => element),
      ends: said.map(({ signature }) => (length += signature.length + 1))
    };
    joined.set(spelling, made);
    return made;
  };

  return {
    innermostWith: (signature, spelling) => {
      const all = join(spelling);
      const holding: PageElement[] = [];
      let hit = all.text.indexOf(signature);
      while (hit !== -1) {
        const at = holderAt(all, hit);
        const element = all.elements[at];
        if (element) holding.push(element);
        hit = all.text.indexOf(signature, all.ends[at] ?? all.text.length);
      }
      return holding.filter((element, at) => {
        const next = holding[at + 1];
        return !next || !contains(element, next);
      });
    }
  };
}
