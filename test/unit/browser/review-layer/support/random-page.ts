/*
 * read-when: A browser-layer test needs a large or randomly shaped page over the fake page.
 */

import { FakeDocument } from "./fake-page.ts";
import type { FakeChild, FakeElement } from "./fake-page.ts";

const CONTAINERS = ["div", "div", "section", "p", "span", "span", "b", "ul", "li", "li", "details", "summary", "h2", "h3", "pre"];
const LEAVES = ["p", "p", "span", "span", "b", "a", "li", "h2", "h3", "h4", "code", "img", "br", "script", "style", "svg", "canvas", "template"];
const TEXTS = ["", "", "   ", "alpha beta", "gamma", "Results", "Results", "delta epsilon zeta", "é", "\u200B", " ", "\u0301mark first", "same words", "same words", "line\nbreak"];
const HIDING = ["script", "svg", "template"];
const SIZE_OF_LONG_RUN = 60;

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomPage(seed: number, size: number, depth: number): FakeDocument {
  const random = seeded(seed);
  const doc = new FakeDocument();
  let left = size;
  const pick = (list: readonly string[]): string => list[Math.floor(random() * list.length)] ?? "p";
  const attributes = (): Record<string, string> => {
    const made: Record<string, string> = {};
    if (random() < 0.3) made["class"] = pick(["card", "card pill", "lahe-mark card", "row", "choice"]);
    if (random() < 0.05) made["id"] = "id" + String(Math.floor(random() * 1000));
    if (random() < 0.02) made["data-lahe"] = "chrome";
    return made;
  };
  const grow = (level: number): FakeElement => {
    left -= 1;
    if (level < depth && random() < 0.6) {
      const children: FakeChild[] = [];
      const count = 1 + Math.floor(random() * (random() < 0.08 ? SIZE_OF_LONG_RUN : 4));
      for (let i = 0; i < count && left > 0; i += 1) children.push(grow(level + 1));
      return doc.element(random() < 0.03 ? pick(HIDING) : pick(CONTAINERS), attributes(), ...children);
    }
    return doc.element(pick(LEAVES), attributes(), pick(TEXTS));
  };
  while (left > 0) doc.body.append(grow(1));
  return doc;
}
