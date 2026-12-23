/*
 * read-when: Comparing a renewed page reading with a fresh one, or adding a new kind of answer to PageReading.
 */

import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import type { PageReading } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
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

function changePage(doc: FakeDocument, random: Random): void {
  const elements = everyElement(doc.body);
  const element = pick(random, elements, doc.body);
  const parent = element.parentNode;
  const words = pick(random, WORDS, "");
  const texts = everyNode(doc.body).filter((node) => node.nodeType === 3);
  const kind = Math.floor(random() * 9);
  if (kind === 0) element.setText(words);
  else if (kind === 1) element.append(words);
  else if (kind === 2) element.insert(newElement(doc, random, 2), Math.floor(random() * 4));
  else if (kind === 3 && elements.length > 20) parent?.remove(element);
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
  } else {
    const text = pick(random, texts, null);
    if (text) doc.body.writeText(text, words);
  }
}

function answersOf(reading: PageReading, root: FakeElement): readonly (readonly [string, readonly unknown[]])[] {
  const answers: (readonly [string, readonly unknown[]])[] = [["elements", reading.elements()]];
  for (const tag of TAGS) answers.push(["tag " + tag, reading.withTag(tag)]);
  for (const name of NAMES) {
    answers.push(["stamp " + name, reading.withStamp(name)]);
    answers.push(["author " + name, reading.withAuthorName(name)]);
    answers.push(["choice " + name, reading.choiceGroups(name)]);
  }
  everyElement(root).forEach((element, i) => {
    const name = String(i) + " " + element.tagName + " ";
    const { list, at, after } = reading.siblings(element);
    const rings = reading.rings(element);
    answers.push(
      [name + "words", [reading.words(element)]],
      [name + "signature", [reading.signature(element, "embedded"), reading.signature(element, "raw")]],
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
  let reading = readPage(doc.body);
  answersOf(reading, doc.body);
  for (let round = 0; round < rounds; round += 1) {
    const count = 1 + Math.floor(random() * 3);
    for (let i = 0; i < count; i += 1) changePage(doc, random);
    const next = reading.renew(handOver(observer.takeRecords()));
    if (next) renewed += 1;
    reading = next ?? readPage(doc.body);
    const kept = answersOf(reading, doc.body);
    const fresh = answersOf(readPage(doc.body), doc.body);
    fresh.forEach(([name, answer], i) => {
      compared += 1;
      if (!same(kept[i]?.[1] ?? [], answer)) different.push("seed " + String(seed) + " round " + String(round) + ": " + name);
    });
  }
  return { compared, renewed, different };
}
