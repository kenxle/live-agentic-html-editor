/*
 * read-when: A test of where a lost comment points fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import type { Resolution } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import { mint } from "../../../../../src/browser/review-layer/anchoring/mint-reference.ts";
import { bestGuess } from "../../../../../src/browser/review-layer/anchoring/pointing.ts";
import type { Guess } from "../../../../../src/browser/review-layer/anchoring/pointing.ts";
import { withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

export function domTypesFit(element: Element, html: HTMLElement, doc: Document): void {
  const guesses: readonly Guess<Element>[] = [bestGuess({}, doc), bestGuess({}, element), bestGuess({}, null)];
  const found: (Element | null)[] = [...guesses.map((guess) => guess.element), bestGuess({}, html).element];
  const apart: [
    Guess<Element> extends Resolution<Element> ? never : true,
    Resolution<Element> extends Guess<Element> ? never : true
  ] = [true, true];
  assert.ok(found.length > apart.length);
}

const WORDS = [
  "Runners come back too fast after a layoff.",
  "The third week is where it shows.",
  "Say which week this is about.",
  "One page, one ask, and a number."
] as const;

interface Article {
  readonly doc: FakeDocument;
  readonly paragraphs: readonly FakeElement[];
}

function article(texts: readonly string[]): Article {
  const doc = new FakeDocument();
  const paragraphs = texts.map((text) => doc.element("p", { class: "para__body" }, text));
  doc.body.append(doc.element("main", {}, ...paragraphs.map((p) => doc.element("section", { class: "para" }, p))));
  return { doc, paragraphs };
}

function nth(page: Article, index: number): FakeElement {
  const found = page.paragraphs[index];
  assert.ok(found);
  return found;
}

function minted(page: Article, index: number): ReturnType<typeof mint> {
  return mint({ element: nth(page, index), root: page.doc });
}

function swapped(second: string): Article {
  return article([WORDS[0], WORDS[1], second, WORDS[3]]);
}

test("a reworded passage is pointed at by identity, and the write still refuses", () => {
  const ref = minted(article(WORDS), 2);
  const edited = swapped("Name the week in the heading.");
  assert.equal(resolve(ref, edited.doc).element, null, "these are not the same words");
  const guess = bestGuess(ref, edited.doc);
  assert.ok(guess.element);
  assert.equal(guess.element, nth(edited, 2));
});

test("a comment survives a rewrite of the words it was made of, on the classes the author wrote", () => {
  const door = (words: string): { doc: FakeDocument; pill: FakeElement } => {
    const doc = new FakeDocument();
    const pill = doc.element("span", { class: "door-card__pill" }, words);
    const card = doc.element("a", { class: "door-card" }, doc.element("span", { class: "door-card__types" }, "(.TXT, .MD)"), pill);
    doc.body.append(doc.element("main", {}, doc.element("div", { class: "door-grid" }, card)));
    return { doc, pill };
  };
  const before = door("When you have already written it down");
  const ref = mint({ element: before.pill, root: before.doc });
  const after = door("Upload what you already wrote");
  assert.equal(resolve(ref, after.doc).element, null);
  const guess = bestGuess(ref, after.doc);
  assert.ok(guess.element && "via" in guess && guess.via === "identity");
  assert.equal(guess.element, after.pill);
  assert.ok(guess.reasons.includes("classes"), "on what the author wrote, not on the text");
});

test("a removed passage is not claimed by the neighbor that moved up into its place", () => {
  const ref = minted(article(WORDS), 2);
  const without = article([WORDS[0], WORDS[1], WORDS[3]]);
  assert.equal(resolve(ref, without.doc).element, null);
  assert.deepEqual(bestGuess(ref, without.doc), { element: null });
});

test("an empty element standing at the saved path is accepted", () => {
  const ref = minted(article(WORDS), 2);
  const emptied = swapped("");
  assert.deepEqual(bestGuess(ref, emptied.doc), { element: nth(emptied, 2), via: "position" });
});

test("a tie is settled only by place, and the row now standing there need not be the one meant", () => {
  const rows = (texts: readonly string[], lists: readonly string[] = []): { doc: FakeDocument; items: readonly FakeElement[] } => {
    const doc = new FakeDocument();
    const items = texts.map((text) => doc.element("li", { class: "row" }, text));
    const before = lists.map((text) => doc.element("ul", {}, doc.element("li", { class: "other" }, text)));
    doc.body.append(doc.element("main", {}, ...before, doc.element("ul", {}, ...items)));
    return { doc, items };
  };
  const first = rows(["Alpha", "Beta"]);
  const [alpha] = first.items;
  assert.ok(alpha);
  const ref = mint({ element: alpha, root: first.doc });
  const after = rows(["Delta", "Gamma"]);
  assert.equal(resolve(ref, after.doc).element, null, "nothing may be written into either");
  assert.deepEqual(bestGuess(ref, after.doc), { element: after.items[0], via: "position" });

  const moved = rows(["Gamma", "Delta"], ["unrelated"]);
  assert.deepEqual(bestGuess(ref, moved.doc), { element: null }, "a tie with nobody at the saved path is refused");
});

function classes(count: number): readonly string[] {
  return [...Array(count).keys()].map((i) => "c" + String(i));
}

test("the margin is 20: a lead of 20 wins by identity, and a lead of 19 is a tie settled by place", () => {
  const lead = (runnerUp: number): Guess<FakeElement> => {
    const doc = new FakeDocument();
    doc.body.append(
      doc.element("p", { class: classes(40).join(" ") }, "one"),
      doc.element("p", { class: classes(runnerUp).join(" ") }, "two")
    );
    const fingerprint = { tag: "p", classes: classes(40), chain: [{ tag: "body" }] };
    return bestGuess({ path: "body>p:2", fingerprint }, doc);
  };
  const clear = lead(20);
  assert.ok(clear.element && "via" in clear);
  assert.equal(clear.via, "identity");
  assert.equal(clear.element.textContent, "one");
  const near = lead(21);
  assert.ok(near.element);
  assert.equal(near.element.textContent, "two");
  assert.deepEqual(Object.keys(near).sort(), ["element", "via"], "a guess by place carries no reasons");
});

test("a total of 54 is no guess, and 55 is one", () => {
  const guess = (shared: number): Guess<FakeElement> => {
    const doc = new FakeDocument();
    doc.body.append(doc.element("h2", {}, "Doors"), doc.element("p", { class: classes(shared).join(" ") }, "words"));
    return bestGuess({ heading: "Doors", fingerprint: { tag: "p", classes: classes(40) } }, doc);
  };
  assert.deepEqual(guess(39), { element: null });
  assert.equal(guess(40).element?.textContent, "words");
});

test("a name the author wrote wins on its own, on a page rebuilt around it", () => {
  const before = new FakeDocument();
  const named = before.element("div", { "data-review-region": "the upload door" }, "anything at all");
  before.body.append(before.element("main", {}, named, before.element("div", {}, "something else")));
  const ref = mint({ element: named, root: before });

  const after = new FakeDocument();
  const moved = after.element("div", { "data-review-region": "the  upload door" }, "completely different words");
  after.body.append(after.element("header", {}, "a new banner"), after.element("section", {}, after.element("p", {}, "unrelated"), moved));
  const guess = bestGuess(ref, after);
  assert.ok(guess.element && "via" in guess && guess.via === "identity");
  assert.equal(guess.element, moved);
  assert.equal(guess.reasons[0], "author region name");
});

test("a drawing is a candidate, and the scope never is", () => {
  const doc = new FakeDocument();
  const drawing = doc.element("svg", { "data-review-region": "chart" }, doc.element("path", {}));
  doc.body.append(doc.element("p", {}, "text"), drawing);
  assert.equal(bestGuess({ attr: "chart" }, doc).element, drawing);
  doc.body.setAttribute("data-review-region", "whole page");
  assert.deepEqual(bestGuess({ attr: "whole page" }, doc), { element: null });
});

test("nothing to go on is no guess, and the page is not asked", () => {
  const doc = new FakeDocument();
  doc.body.append(doc.element("p", {}, "text"));
  const calls = doc.pageCalls(() => {
    for (const stored of [null, undefined, {}, { path: "body>p:1", heading: "x", prefix: "a", suffix: "b" }]) {
      assert.deepEqual(bestGuess(stored, doc), { element: null });
    }
  });
  assert.equal(calls, 0);
  assert.deepEqual(bestGuess({ attr: "x" }, null), { element: null });
});

test("a page that shares nothing gives no guess, and a page from the same template guesses by place", () => {
  const ref = minted(article(WORDS), 2);
  const elsewhere = new FakeDocument();
  elsewhere.body.append(
    elsewhere.element("article", { class: "post" }, elsewhere.element("h1", {}, "Nothing here."), elsewhere.element("blockquote", {}, "Nor here."))
  );
  assert.equal(resolve(ref, elsewhere).element, null);
  assert.deepEqual(bestGuess(ref, elsewhere), { element: null });
  const template = article(["Nothing here.", "Nor here.", "Nor here either.", "Nor this."]);
  const guess = bestGuess(ref, template.doc);
  assert.ok(guess.element && "via" in guess);
  assert.equal(guess.via, "position");
});

test("a straight apostrophe made curly, or words said twice, still leave the mark somewhere to go", () => {
  const straight = article(["When you've already written it down", WORDS[1], WORDS[2]]);
  const ref = minted(straight, 0);
  const curly = article(["When you’ve already written it down", WORDS[1], WORDS[2]]);
  assert.equal(resolve(ref, curly.doc).element, null);
  assert.equal(bestGuess(ref, curly.doc).element, nth(curly, 0));

  const one = article(["A lead-in line.", WORDS[1], "A trailing line."]);
  const tied = minted(one, 1);
  const twice = article(["A lead-in line.", WORDS[1], "A trailing line.", "A lead-in line.", WORDS[1], "A trailing line."]);
  const verdict = resolve(tied, twice.doc);
  assert.equal(verdict.element, null);
  assert.equal(verdict.failureCode, "ANCHOR_AMBIGUOUS");
  assert.deepEqual(bestGuess(tied, twice.doc), { element: nth(twice, 1), via: "position" });
});

test("every page that gives a guess after a reword refuses the write", () => {
  const ref = minted(article(WORDS), 2);
  for (const text of ["Named the week in the heading instead.", "Say which week this is about…"]) {
    const page = swapped(text);
    assert.ok(bestGuess(ref, page.doc).element);
    assert.equal(resolve(ref, page.doc).element, null);
  }
});

function tree(): { doc: FakeDocument; target: FakeElement } {
  const doc = new FakeDocument().withWindow();
  let count = 0;
  const made = (depth: number, index: number): FakeElement => {
    count += 1;
    const name = "node " + String(depth) + "." + String(index) + " " + String(count);
    if (depth === 22) return doc.element("li", { class: "leaf" }, name);
    const children = depth < 3 ? [0, 1, 2, 3].map((i) => made(depth + 1, i)) : [made(depth + 1, 0)];
    return doc.element("div", { class: "branch d" + String(depth) }, doc.element("h3", {}, name), ...children);
  };
  doc.body.append(...[...Array(3).keys()].map((i) => made(0, i)));
  const target = doc.querySelectorAll("li")[5];
  assert.ok(target);
  return { doc, target };
}

function list(which: "first" | "last"): { doc: FakeDocument; target: FakeElement } {
  const doc = new FakeDocument().withWindow();
  const rows = [...Array(4000).keys()].map((i) => doc.element("li", { class: "row" }, "row number " + String(i) + " with words"));
  doc.body.append(doc.element("h2", {}, "List"), doc.element("ul", {}, ...rows));
  const target = rows[which === "first" ? 0 : rows.length - 1];
  assert.ok(target);
  return { doc, target };
}

function elementsUnder(element: FakeElement): number {
  return element.elements.reduce((sum, child) => sum + 1 + elementsUnder(child), 0);
}

test("one guess reads each element at most 16 attributes, and 100 guesses in one session read no more than one", () => {
  for (const build of [tree, () => list("first"), () => list("last")]) {
    const measure = (guesses: number): { calls: number; attributes: number; elements: number } => {
      const page = build();
      const ref = mint({ element: page.target, root: page.doc });
      page.target.setText("Rewritten by the agent so nothing matches the stored words.");
      const before = page.doc.calls.getAttribute;
      const calls = page.doc.pageCalls(() => {
        withPageReading(page.doc, () => {
          for (let i = 0; i < guesses; i += 1) assert.equal(bestGuess(ref, page.doc).element, page.target);
        });
      });
      return { calls, attributes: page.doc.calls.getAttribute - before, elements: elementsUnder(page.doc.body) };
    };
    const one = measure(1);
    assert.ok(one.elements >= 4000, "page size " + String(one.elements));
    assert.ok(one.attributes <= 16 * one.elements, String(one.attributes) + " attributes on " + String(one.elements));
    assert.equal(measure(100).calls, one.calls, "100 lost records make the calls of one");
  }
});

test("one guess asks the watcher once", () => {
  const doc = new FakeDocument().withWindow();
  doc.body.append(...["a", "b", "c"].map((text) => doc.element("p", { class: "pill" }, text)));
  let asked = 0;
  withPageReading(doc, () => {
    for (const watcher of doc.watchers) {
      const take = watcher.takeRecords.bind(watcher);
      watcher.takeRecords = () => {
        asked += 1;
        return take();
      };
    }
    bestGuess({ fingerprint: { tag: "p", classes: ["pill"] }, prefix: "a" }, doc);
  });
  assert.equal(asked, 1);
});

test("a class moved between two guesses is seen by the second", () => {
  const doc = new FakeDocument().withWindow();
  const [a, b] = ["first words", "second words"].map((text) => doc.element("p", {}, text));
  assert.ok(a && b);
  a.setAttribute("class", "pill");
  doc.body.append(a, b);
  const stored = { fingerprint: { tag: "p", classes: ["pill"], chain: [{ tag: "body" }] }, suffix: "zz" };
  withPageReading(doc, () => {
    assert.equal(bestGuess(stored, doc).element, a);
    a.removeAttribute("class");
    b.setAttribute("class", "pill");
    assert.equal(bestGuess(stored, doc).element, b);
  });
});
