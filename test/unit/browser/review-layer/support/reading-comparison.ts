/*
 * read-when: Comparing a renewed page reading with a fresh one, or adding a new kind of answer to PageReading.
 */

import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import type { PageReading } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import type { PageElement } from "../../../../../src/browser/review-layer/anchoring/page-element.ts";
import { FakeElement, FakeObserver } from "./fake-page.ts";
import type { FakeChange, FakeDocument, FakeNode } from "./fake-page.ts";
import { randomPage, seeded } from "./random-page.ts";

export interface ReadingComparison {
  readonly compared: number;
  readonly renewed: number;
  readonly different: readonly string[];
}

const TAGS = ["p", "div", "section", "span", "b", "li", "ul", "h2", "h3", "pre", "svg", "script", "br", "img"];
const WORDS = ["", "  ", "alpha", "beta gamma", "e", "\u200B", "\u0301mark", "same words", "two\nlines", "Results"];
const NAMES = ["one", "two", "three"];
const ATTRIBUTES: readonly (readonly [string, readonly (string | null)[]])[] = [
  ["data-lahe-id", [...NAMES, null]],
  ["data-review-region", [...NAMES, null]],
  ["data-choice", [...NAMES, null]],
  ["class", ["choice", "card", "choice card", null]],
  ["data-lahe", ["chrome", "wrap", "", null]],
  ["src", ["a.png", "b.png", null]],
  ["id", ["one", "two", null]],
  ["style", ["color: red", null]],
  ["aria-label", ["Revenue", null]],
  ["fill", ["red", "blue"]]
];
const SAVED_WORDS = ["alpha", "beta gamma", "gamma alpha", "same words", "same words same words", "e", "two lines", "Results", "alpha beta", "gamma"];
const SAVED_SIGNATURES = ["img|src=a.png", "src=b.png", "id=one", "aria-label=Revenue", "svg|", "text="];

type Random = () => number;

function pick<T>(random: Random, list: readonly T[], otherwise: T): T {
  return list[Math.floor(random() * list.length)] ?? otherwise;
}

function everyNode(node: FakeNode): FakeNode[] {
  return [node, ...node.childNodes.flatMap(everyNode)];
}

function everyElement(root: FakeElement): FakeElement[] {
  return everyNode(root).filter((node): node is FakeElement => node instanceof FakeElement);
}

function newElement(doc: FakeDocument, random: Random, depth: number): FakeElement {
  const attributes: Record<string, string> = {};
  if (random() < 0.15) attributes["data-lahe-id"] = pick(random, NAMES, "one");
  if (random() < 0.15) attributes["data-review-region"] = pick(random, NAMES, "one");
  if (random() < 0.1) attributes["data-lahe"] = "chrome";
  if (random() < 0.15) {
    attributes["class"] = "choice";
    attributes["data-choice"] = pick(random, NAMES, "one");
  }
  const inside = depth > 0 && random() < 0.5 ? [newElement(doc, random, depth - 1)] : [];
  return doc.element(pick(random, TAGS, "p"), attributes, pick(random, WORDS, ""), ...inside, pick(random, WORDS, ""));
}

function bringBack(doc: FakeDocument, random: Random, away: FakeElement[]): void {
  const element = away.pop();
  if (!element) return;
  for (const node of everyNode(element)) if (node.nodeType === 3 && random() < 0.5) node.data = pick(random, WORDS, "");
  pick(random, everyElement(doc.body), doc.body).insert(element, Math.floor(random() * 4));
}

function changePage(doc: FakeDocument, random: Random, away: FakeElement[]): void {
  const elements = everyElement(doc.body);
  const element = pick(random, elements, doc.body);
  const parent = element.parentNode;
  const words = pick(random, WORDS, "");
  const texts = everyNode(doc.body).filter((node) => node.nodeType === 3);
  const kind = Math.floor(random() * 13);
  if (kind === 0) element.setText(words);
  else if (kind === 1) element.append(words);
  else if (kind === 2) element.insert(newElement(doc, random, 2), Math.floor(random() * 4));
  else if (kind === 3 && elements.length > 20) {
    parent?.remove(element);
    if (parent && random() < 0.5) away.push(element);
  }
  else if (kind === 4) {
    const to = pick(random, elements, doc.body);
    if (!everyElement(element).includes(to)) to.insert(element, Math.floor(random() * 4));
  } else if (kind === 5) {
    const swapped = doc.element(pick(random, TAGS, "p"));
    if (parent) {
      const at = parent.elements.indexOf(element);
      swapped.append(...element.childNodes.slice());
      parent.remove(element);
      parent.insert(swapped, at);
    }
  } else if (kind === 6) {
    const text = pick(random, texts, null);
    if (text) element.append(text);
  } else if (kind > 8) {
    const [name, values] = pick(random, ATTRIBUTES, ["class", ["card"]]);
    const value = pick(random, values, null);
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  } else {
    const text = pick(random, texts, null);
    if (text) doc.body.writeText(text, words);
  }
}

type Holds = (element: PageElement) => boolean;
export interface Searches {
  words(reading: PageReading, saved: string): readonly PageElement[];
  signature(reading: PageReading, saved: string): readonly PageElement[];
}

function innermost(reading: PageReading, element: PageElement, holds: Holds, found: PageElement[]): boolean {
  if (!holds(element)) return false;
  let isBelow = false;
  for (const child of reading.inner(element)) if (innermost(reading, child, holds, found)) isBelow = true;
  if (!isBelow) found.push(element);
  return true;
}

function isAround(outer: PageElement, inner: PageElement | undefined): boolean {
  for (let at = inner?.parentElement; at; at = at.parentElement) if (at === outer) return true;
  return false;
}

export const ASKING_EVERY_ELEMENT: Searches = {
  words: (reading, saved) => {
    const found: PageElement[] = [];
    innermost(reading, reading.scope, (element) => reading.words(element).includes(saved), found);
    return found;
  },
  signature: (reading, saved) =>
    [reading.scope, ...reading.elements()]
      .filter((element) => reading.signature(element, "embedded").includes(saved))
      .filter((element, at, holding) => !isAround(element, holding[at + 1]))
};
export const AS_BUILT: Searches = {
  words: (reading, saved) => reading.innermostWithWords(saved),
  signature: (reading, saved) => reading.innermostWithSignature(saved, "embedded")
};

function answersOf(reading: PageReading, root: FakeElement, search: Searches): readonly (readonly [string, readonly unknown[]])[] {
  const answers: (readonly [string, readonly unknown[]])[] = [["elements", reading.elements()]];
  for (const tag of TAGS) answers.push(["tag " + tag, reading.withTag(tag)]);
  for (const name of NAMES) {
    answers.push(["stamp " + name, reading.withStamp(name)]);
    answers.push(["author " + name, reading.withAuthorName(name)]);
    answers.push(["choice " + name, reading.choiceGroups(name)]);
  }
  for (const saved of SAVED_WORDS) answers.push(["words " + saved, search.words(reading, saved)]);
  for (const saved of SAVED_SIGNATURES) answers.push(["signature " + saved, search.signature(reading, saved)]);
  everyElement(root).forEach((element, i) => {
    const name = String(i) + " " + element.tagName + " ";
    const { list, at, after } = reading.siblings(element);
    const rings = reading.rings(element);
    answers.push(
      [name + "words", [reading.words(element)]],
      [name + "signature", [reading.signature(element, "embedded"), reading.signature(element, "raw")]],
      [name + "as compared", [reading.textIn(element), reading.markupIn(element)]],
      [name + "ordinal", [reading.tagOrdinal(element)]],
      [name + "heading", [reading.heading(element)]],
      [name + "inner", reading.inner(element)],
      [name + "siblings", [at, after, ...list]],
      [name + "rings", rings],
      [name + "sides", rings.map((ring) => reading.sides(ring)).flatMap((side) => [side.before, side.after])]
    );
  });
  return answers;
}

function same(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export function compareRenewed(
  seed: number,
  rounds: number,
  handOver: (changes: readonly FakeChange[]) => readonly FakeChange[] = (changes) => changes
): ReadingComparison {
  const doc = randomPage(seed, 60, seed % 3 === 0 ? 14 : 6);
  const random = seeded(seed * 7919);
  const observer = new FakeObserver(doc.watchers);
  observer.observe();
  const different: string[] = [];
  let compared = 0;
  let renewed = 0;
  const away: FakeElement[] = [];
  let reading = readPage(doc.body);
  answersOf(reading, doc.body, AS_BUILT);
  for (let round = 0; round < rounds; round += 1) {
    const count = 1 + Math.floor(random() * 3);
    if (random() < 0.3) bringBack(doc, random, away);
    for (let i = 0; i < count; i += 1) changePage(doc, random, away);
    const next = reading.renew(handOver(observer.takeRecords()));
    if (next !== reading) renewed += 1;
    reading = next;
    if (random() < 0.25) continue;
    const kept = answersOf(reading, doc.body, AS_BUILT);
    const fresh = answersOf(readPage(doc.body), doc.body, ASKING_EVERY_ELEMENT);
    fresh.forEach(([name, answer], i) => {
      compared += 1;
      if (!same(kept[i]?.[1] ?? [], answer)) different.push("seed " + String(seed) + " round " + String(round) + ": " + name);
    });
  }
  return { compared, renewed, different };
}
