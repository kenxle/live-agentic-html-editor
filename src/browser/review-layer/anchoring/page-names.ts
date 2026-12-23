/*
 * read-when: An element with a stamp, an author's region name or a choice group's name is not found, or is found after it lost it.
 */

import { CHOICE_MARKUP } from "../../../contract/choice.ts";
import { AUTHOR_REGION_ATTR, STAMP_ATTR } from "../../../contract/markers.ts";
import { classesOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { Names, PageFacts } from "./page-facts.ts";

export interface PageNames {
  readonly withStamp: (stamp: string) => readonly PageElement[];
  readonly withAuthorName: (name: string) => readonly PageElement[];
  readonly choiceGroups: (name: string) => readonly PageElement[];
}
export interface NamesSource {
  readonly scope: PageElement;
  readonly facts: PageFacts;
  readonly children: (element: PageElement) => readonly PageElement[];
  readonly skipped: (element: PageElement) => boolean;
  readonly drawing: (element: PageElement) => boolean;
}
type Index = ReadonlyMap<string, readonly PageElement[]>;
interface Indexes {
  readonly from: readonly PageElement[];
  readonly by: { readonly [Name in "stamp" | "author" | "group"]: Index };
}

const NOBODY: readonly PageElement[] = [];

function readNames(element: PageElement): Names {
  const name = element.getAttribute(CHOICE_MARKUP.NAME_ATTR);
  const isGroup = name !== null && classesOf(element).includes(CHOICE_MARKUP.GROUP_CLASS);
  return {
    stamp: element.getAttribute(STAMP_ATTR) || null,
    author: element.getAttribute(AUTHOR_REGION_ATTR),
    group: isGroup ? name : null,
    mayBeGroup: name !== null
  };
}

export function createNames({ scope, facts, children, skipped, drawing }: NamesSource): PageNames {
  let kept: Indexes | null = null;

  const namesOf = (element: PageElement): Names => {
    const known = facts.of(element);
    known.names ??= readNames(element);
    return known.names;
  };

  const namedUnder = (element: PageElement): readonly PageElement[] => {
    const known = facts.of(element);
    if (known.named) return known.named;
    const { stamp, author, group } = namesOf(element);
    const isNamed = stamp !== null || author !== null || group !== null;
    const found: PageElement[] = isNamed ? [element] : [];
    if (element === scope || !skipped(element)) {
      for (const child of children(element)) {
        if (!skipped(child) || drawing(child)) for (const named of namedUnder(child)) found.push(named);
      }
    }
    known.named = found.length > 0 ? found : NOBODY;
    return known.named;
  };

  const indexBy = (elements: readonly PageElement[], nameIn: (element: PageElement) => string | null): Index => {
    const made = new Map<string, PageElement[]>();
    for (const element of elements) {
      const name = nameIn(element);
      if (name === null) continue;
      const same = made.get(name);
      if (same) same.push(element);
      else made.set(name, [element]);
    }
    return made;
  };

  const indexes = (): Indexes => {
    const from = namedUnder(scope);
    if (kept?.from === from) return kept;
    kept = {
      from,
      by: {
        stamp: indexBy(from, (element) => namesOf(element).stamp),
        author: indexBy(from, (element) => (element === scope || skipped(element) ? null : namesOf(element).author)),
        group: indexBy(from, (element) => namesOf(element).group)
      }
    };
    return kept;
  };

  return {
    withStamp: (stamp) => indexes().by.stamp.get(stamp) ?? NOBODY,
    withAuthorName: (name) => indexes().by.author.get(name) ?? NOBODY,
    choiceGroups: (name) => indexes().by.group.get(name) ?? NOBODY
  };
}
