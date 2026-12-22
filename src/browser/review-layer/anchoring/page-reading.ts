/*
 * read-when: The anchor engine reads the page too often, or needs a new fact about an element.
 */

import { CHOICE_MARKUP } from "../../../contract/choice.ts";
import { AUTHOR_REGION_ATTR, STAMP_ATTR, TOOL_ATTR, isToolAttrName } from "../../../contract/markers.ts";
import { rawTextOf } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { isBlockTag, isDroppedSubtreeTag } from "../../../domain/html-syntax.ts";
import { normalizeText } from "../../../domain/text.ts";
import { classesOf, tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import { createHeadings } from "./page-headings.ts";
import { isDrawing, isSkipped } from "./page-tree.ts";
import { signatureOfElement } from "./signature.ts";
import type { SignatureSpelling } from "./signature.ts";

export interface Siblings {
  readonly list: readonly PageElement[];
  readonly at: number;
  readonly after: number;
}
export interface Sides {
  readonly before: string;
  readonly after: string;
}
export interface ChangedNode extends TextSourceNode {
  readonly parentElement: PageElement | null;
}
export interface PageChange {
  readonly type: string;
  readonly attributeName: string | null;
  readonly target: ChangedNode;
  readonly addedNodes: ArrayLike<ChangedNode>;
  readonly removedNodes: ArrayLike<ChangedNode>;
}
export interface PageReading {
  readonly scope: PageElement;
  words(element: PageElement): string;
  signature(element: PageElement, spelling: SignatureSpelling): string;
  inner(element: PageElement): readonly PageElement[];
  siblings(element: PageElement): Siblings;
  tagOrdinal(element: PageElement): number;
  heading(element: PageElement): string | null;
  rings(element: PageElement): readonly PageElement[];
  sides(ring: PageElement): Sides;
  elements(): readonly PageElement[];
  withTag(tag: string): readonly PageElement[];
  withStamp(stamp: string): readonly PageElement[];
  withAuthorName(name: string): readonly PageElement[];
  choiceGroups(name: string): readonly PageElement[];
  renew(changes: readonly PageChange[]): PageReading | null;
}

export function countsAsChange(change: Pick<PageChange, "type" | "attributeName">): boolean {
  if (change.type !== "attributes" || change.attributeName === null) return true;
  const name = change.attributeName;
  return !isToolAttrName(name) || name === STAMP_ATTR || name === TOOL_ATTR;
}

interface Place {
  readonly at: number;
  readonly after: number;
  readonly tagOrdinal: number;
}
interface Family {
  readonly list: readonly PageElement[];
  readonly places: ReadonlyMap<PageElement, Place>;
}
interface Line {
  readonly text: string;
  readonly endBefore: readonly number[];
  readonly startFrom: readonly number[];
}

type Part = string | TextSourceNode;
type Index = ReadonlyMap<string, readonly PageElement[]>;

interface NodeFacts {
  readonly skipped: Map<TextSourceNode, boolean>;
  readonly drawings: Map<TextSourceNode, boolean>;
  readonly children: Map<TextSourceNode, readonly PageElement[]>;
  readonly inner: Map<TextSourceNode, readonly PageElement[]>;
  readonly families: Map<TextSourceNode, Family>;
  readonly parts: Map<TextSourceNode, readonly Part[]>;
  readonly words: Map<TextSourceNode, string>;
  readonly lines: Map<TextSourceNode, Line>;
  readonly signatures: Readonly<Record<SignatureSpelling, Map<TextSourceNode, string>>>;
}
interface NameIndexes {
  stamps?: Index;
  authors?: Index;
  choices?: Index;
}
interface TreeFacts {
  readonly rings: Map<TextSourceNode, readonly PageElement[]>;
  elements?: readonly PageElement[];
  tags?: Index;
}

const ELEMENT_NODE = 1;
const NAMING_ATTRIBUTES = [STAMP_ATTR, AUTHOR_REGION_ATTR, CHOICE_MARKUP.NAME_ATTR] as const;
const NO_SIBLINGS: Siblings = { list: [], at: 0, after: 0 };
const NO_SIDES: Sides = { before: "", after: "" };

function cached<K, V>(map: Map<K, V>, key: K, work: () => V): V {
  const known = map.get(key);
  if (known !== undefined) return known;
  const made = work();
  map.set(key, made);
  return made;
}

function index(elements: readonly PageElement[], keysOf: (element: PageElement) => readonly string[]): Index {
  const made = new Map<string, PageElement[]>();
  for (const element of elements) {
    for (const key of keysOf(element)) cached(made, key, (): PageElement[] => []).push(element);
  }
  return made;
}

function joinedLine(texts: readonly string[]): Line {
  const pieces: string[] = [];
  const endBefore = [0];
  const startOf: number[] = [];
  let length = 0;
  for (const text of texts) {
    if (text === "") {
      startOf.push(-1);
    } else {
      if (length > 0) length += 1;
      startOf.push(length);
      length += text.length;
      pieces.push(text);
    }
    endBefore.push(length);
  }
  const startFrom = [length];
  let next = length;
  for (let i = startOf.length - 1; i >= 0; i -= 1) {
    const start = startOf[i];
    if (start !== undefined && start >= 0) next = start;
    startFrom.push(next);
  }
  startFrom.reverse();
  return { text: pieces.join(" "), endBefore, startFrom };
}

function isElement(node: TextSourceNode): boolean {
  return node.nodeType === ELEMENT_NODE;
}

function nameOf(node: TextSourceNode): string {
  return isElement(node) ? (node.tagName?.toLowerCase() ?? "") : "";
}

function isWordless(node: TextSourceNode): boolean {
  const name = nameOf(node);
  return name === "br" || isDroppedSubtreeTag(name);
}

function holdsName(node: TextSourceNode): boolean {
  if (NAMING_ATTRIBUTES.some((name) => (node.getAttribute?.(name) ?? null) !== null)) return true;
  for (let child = node.firstChild; child; child = child.nextSibling) if (holdsName(child)) return true;
  return false;
}

function forgetChildren(facts: NodeFacts, parent: TextSourceNode): void {
  facts.children.delete(parent);
  facts.inner.delete(parent);
  facts.families.delete(parent);
}

function forgetWords(facts: NodeFacts, changed: ChangedNode | null): void {
  let below: ChangedNode | null = null;
  for (let node = changed; node; node = node.parentElement) {
    facts.words.delete(node);
    facts.lines.delete(node);
    facts.signatures.embedded.delete(node);
    facts.signatures.raw.delete(node);
    if (!below || !isBlockTag(nameOf(below))) facts.parts.delete(node);
    below = node;
  }
}

export function readPage(scope: PageElement): PageReading {
  const facts: NodeFacts = {
    skipped: new Map(),
    drawings: new Map(),
    children: new Map(),
    inner: new Map(),
    families: new Map(),
    parts: new Map(),
    words: new Map(),
    lines: new Map(),
    signatures: { embedded: new Map(), raw: new Map() }
  };
  return readingOf(scope, facts, { rings: new Map() }, {});
}

function readingOf(scope: PageElement, facts: NodeFacts, tree: TreeFacts, names: NameIndexes): PageReading {
  const skipped = (node: TextSourceNode): boolean => cached(facts.skipped, node, () => isSkipped(node));
  const drawing = (element: PageElement): boolean => cached(facts.drawings, element, () => isDrawing(element));

  const partsOf = (node: TextSourceNode): readonly Part[] =>
    cached(facts.parts, node, () => {
      const found: Part[] = [];
      let loose = "";
      const endLoose = (): void => {
        found.push(normalizeText(normalizeText(loose)));
        loose = "";
      };
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (!isBlockTag(nameOf(child))) {
          loose += rawTextOf(child, skipped);
        } else if (!skipped(child)) {
          endLoose();
          found.push(child);
        }
      }
      endLoose();
      return found.filter((part) => part !== "");
    });

  const words = (node: TextSourceNode): string =>
    cached(facts.words, node, () => {
      if (isWordless(node)) return "";
      const read = partsOf(node).map((part) => (typeof part === "string" ? part : words(part)));
      return read.filter((text) => text !== "").join(" ");
    });

  const children = (element: PageElement): readonly PageElement[] =>
    cached(facts.children, element, () => Array.from(element.children));

  const inner = (element: PageElement): readonly PageElement[] =>
    cached(facts.inner, element, () => children(element).filter((child) => !skipped(child)));

  const family = (parent: PageElement): Family =>
    cached(facts.families, parent, () => {
      const list: PageElement[] = [];
      const places = new Map<PageElement, Place>();
      const seen = new Map<string, number>();
      for (const child of children(parent)) {
        const tag = tagOf(child);
        const tagOrdinal = (seen.get(tag) ?? 0) + 1;
        seen.set(tag, tagOrdinal);
        const hidden = skipped(child);
        const at = list.length;
        places.set(child, { at, after: hidden ? at : at + 1, tagOrdinal });
        if (!hidden) list.push(child);
      }
      return { list, places };
    });

  const siblings = (element: PageElement): Siblings => {
    const parent = element.parentElement;
    if (!parent) return NO_SIBLINGS;
    const { list, places } = family(parent);
    const place = places.get(element);
    return place ? { list, at: place.at, after: place.after } : NO_SIBLINGS;
  };

  const hasNeighbours = (element: PageElement): boolean => {
    const { list, at, after } = siblings(element);
    return list.length + (at === after ? 1 : 0) > 1;
  };

  const rings = (element: PageElement): readonly PageElement[] => cached(tree.rings, element, () => climb(element));

  const climb = (element: PageElement): readonly PageElement[] => {
    const found: PageElement[] = [];
    let current = element;
    while (current !== scope) {
      if (hasNeighbours(current)) found.push(current);
      const parent = current.parentElement;
      if (!parent || parent === scope) break;
      current = parent;
    }
    return found.length > 0 ? found : [element];
  };

  const sides = (ring: PageElement): Sides => {
    const parent = ring.parentElement;
    if (ring === scope || !parent) return NO_SIDES;
    const { list, at, after } = siblings(ring);
    const line = cached(facts.lines, parent, () => joinedLine(list.map((sibling) => normalizeText(words(sibling)))));
    return { before: line.text.slice(0, line.endBefore[at]), after: line.text.slice(line.startFrom[after]) };
  };

  const elements = (): readonly PageElement[] => {
    if (tree.elements) return tree.elements;
    const found: PageElement[] = [];
    const visit = (parent: PageElement): void => {
      for (const child of children(parent)) {
        const hidden = skipped(child);
        if (hidden && !drawing(child)) continue;
        found.push(child);
        if (!hidden) visit(child);
      }
    };
    visit(scope);
    tree.elements = found;
    return found;
  };

  const everything = (): readonly PageElement[] => [scope, ...elements()];
  const named = (map: Index, key: string): readonly PageElement[] => map.get(key) ?? [];

  const headings = createHeadings({ scope, words, siblings, inner });

  return {
    scope,
    words,
    signature: (element, spelling) => cached(facts.signatures[spelling], element, () => signatureOfElement(element, spelling)),
    inner,
    siblings,
    rings,
    sides,
    elements,
    heading: headings,
    tagOrdinal: (element) => {
      const parent = element.parentElement;
      return parent ? (family(parent).places.get(element)?.tagOrdinal ?? 0) : 0;
    },
    withTag: (tag) => {
      tree.tags ??= index(everything(), (element) => [tagOf(element)]);
      return named(tree.tags, tag);
    },
    withStamp: (stamp) => {
      names.stamps ??= index(everything(), (element) => {
        const value = element.getAttribute(STAMP_ATTR);
        return value ? [value] : [];
      });
      return named(names.stamps, stamp);
    },
    withAuthorName: (name) => {
      names.authors ??= index(elements(), (element) => {
        const value = skipped(element) ? null : element.getAttribute(AUTHOR_REGION_ATTR);
        return value === null ? [] : [value];
      });
      return named(names.authors, name);
    },
    choiceGroups: (name) => {
      names.choices ??= index(everything(), (element) => {
        const value = element.getAttribute(CHOICE_MARKUP.NAME_ATTR);
        return value !== null && classesOf(element).includes(CHOICE_MARKUP.GROUP_CLASS) ? [value] : [];
      });
      return named(names.choices, name);
    },
    renew: (changes) => {
      if (changes.some((change) => change.type === "attributes")) return null;
      const moved: TextSourceNode[] = [];
      for (const change of changes) {
        const inList = change.type === "childList";
        if (inList) forgetChildren(facts, change.target);
        forgetWords(facts, inList ? change.target : change.target.parentElement);
        moved.push(...[...Array.from(change.addedNodes), ...Array.from(change.removedNodes)].filter(isElement));
      }
      return readingOf(
        scope,
        facts,
        moved.length > 0 ? { rings: new Map() } : { ...tree },
        moved.some(holdsName) ? {} : { ...names }
      );
    }
  };
}
