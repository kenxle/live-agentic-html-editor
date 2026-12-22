/*
 * read-when: Changing how a saved reference is found on a changed page, or when one of these tests fails.
 * not-for: The predicate alone; see uniqueness.test.ts.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import type { Resolution } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import { descriptorFor, isContainerOfBlocks, subjectFor } from "../../../../../src/browser/review-layer/anchoring/describe.ts";
import {
  findByStamp,
  fingerprintOf,
  foundContextFor,
  headingOf,
  pathOf,
  signatureOf,
  wordsOf
} from "../../../../../src/browser/review-layer/anchoring/element-readers.ts";
import { mint } from "../../../../../src/browser/review-layer/anchoring/mint-reference.ts";
import { eachElement, scopeOf } from "../../../../../src/browser/review-layer/anchoring/page-tree.ts";
import { withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import { choiceRef } from "../../../../../src/contract/choice.ts";
import { CASES, ORIGINAL, REFERENCE } from "../../../../support/data/uniqueness-corpus.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";
import { article, at, pageOf } from "./support-pages.ts";
import type { Page } from "./support-pages.ts";

export function domTypesFit(element: Element, html: HTMLElement, svg: SVGElement, image: HTMLImageElement, doc: Document): void {
  const found: (Element | null)[] = [
    resolve({}, doc).element,
    resolve({}, element).element,
    resolve({}, html).element,
    scopeOf(doc)
  ];
  resolve({}, null);
  found.push(...findByStamp(html, "e1"));
  eachElement(html, (child) => found.push(child));
  mint({ element: html, root: doc });
  mint({ element: svg });
  mint({ element: image, root: element });
  descriptorFor(element, doc);
  subjectFor(svg, html);
  isContainerOfBlocks(image);
  headingOf(element, html);
  pathOf(svg, element);
  fingerprintOf(image, html);
  foundContextFor(element, html, { prefix: null });
  wordsOf(svg);
  signatureOf(image);
  withPageReading(doc, () => 1);
}

function unstamped(element: FakeElement, root: FakeElement): ReturnType<typeof mint> {
  return { ...mint({ element, root }), stamp: null };
}

function mintAt(page: Page, index: number): ReturnType<typeof mint> {
  return unstamped(at(page, index), page.doc.body);
}

function refused<E>(got: Resolution<E>, code: string, reason: string): void {
  assert.equal(got.element, null, got.reason);
  assert.equal(got.bound, false);
  assert.equal(got.failureCode, code);
  assert.equal(got.reason, reason);
  assert.equal(got.survivors, got.via === "words" && got.reason === "ambiguous" ? got.survivors : 0);
}

const WORDS = [
  "Runners come back too fast after a layoff.",
  "The third week is where it shows.",
  "Say which week this is about.",
  "One page, one ask, and a number."
];
const REPEATED = "Warm up for ten minutes";

test("the fixture corpus: the engine lands where the predicate lands", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const flat = (element: FakeElement): string => element.textContent.replace(/\s+/g, " ").trim();
  for (const c of CASES) {
    const page = pageOf(c.blocks);
    const got = resolve(ref, page.doc.body);
    assert.equal(got.bound, c.expect.bound, c.name + ": " + got.reason);
    assert.equal(got.reason, c.expect.reason, c.name);
    if (!got.bound) {
      assert.equal(got.element, null, c.name);
      continue;
    }
    const matches = page.blocks.filter((block) => flat(block) === REFERENCE.probe);
    const wanted =
      matches.find((block) => {
        const before = page.blocks[page.blocks.indexOf(block) - 1];
        return before !== undefined && flat(before) === REFERENCE.prefix;
      }) ?? matches[0];
    assert.equal(got.element, wanted, c.name + ": bound to the wrong element");
  }
});

test("each refusal by words has its code and its sentence", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const deleted = pageOf(["one", "two"]);
  refused(resolve(ref, deleted.doc.body), "ANCHOR_NO_TEXT_MATCH", "no_text_match");
  assert.equal(resolve(ref, deleted.doc.body).considered, 0);
  const twice = pageOf([...ORIGINAL, ...ORIGINAL]);
  refused(resolve(ref, twice.doc.body), "ANCHOR_AMBIGUOUS", "ambiguous");
  assert.equal(resolve(ref, twice.doc.body).considered, 2);
  assert.equal(resolve(ref, twice.doc.body).survivors, 2);
});

test("occurrence four of five survives the deletion of occurrence two", () => {
  const doc = new FakeDocument();
  const occurrences: FakeElement[] = [];
  for (const [i, day] of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].entries()) {
    const repeated = doc.element("p", {}, REPEATED);
    occurrences.push(repeated);
    doc.body.append(
      doc.element("p", {}, "Session " + String(i + 1) + " is on " + day + "."),
      repeated,
      doc.element("p", {}, "Then cool down and log the " + day + " session.")
    );
  }
  const [, second, , fourth] = occurrences;
  assert.ok(second && fourth);
  const ref = unstamped(fourth, doc.body);
  assert.equal(ref.text_unique, true);
  assert.equal(resolve(ref, doc.body).element, fourth);
  doc.body.remove(second);
  const after = resolve(ref, doc.body);
  assert.equal(after.element, fourth, after.reason);
});

test("whitespace expansion and collapse both resolve to the same element", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const expanded = pageOf(ORIGINAL.map((text) => "\n   " + text.replace(/ /g, "  ") + "\t\n"));
  const collapsed = pageOf(ORIGINAL.map((text) => text.replace(/\s+/g, " ").trim()));
  assert.equal(resolve(ref, expanded.doc.body).element, at(expanded, 1));
  assert.equal(resolve(ref, collapsed.doc.body).element, at(collapsed, 1));
});

test("reordered siblings still bind the region", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf(ORIGINAL);
  const target = at(page, 1);
  page.doc.body.append(target, at(page, 0));
  assert.equal(resolve(ref, page.doc.body).element, target);
});

test("a duplicate inserted elsewhere never binds the copy", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf(ORIGINAL);
  const target = at(page, 1);
  page.doc.body.append(
    page.doc.element("p", {}, "An unrelated heading for the appendix."),
    page.doc.element("p", {}, REFERENCE.probe),
    page.doc.element("p", {}, "An unrelated closing for the appendix.")
  );
  const got = resolve(ref, page.doc.body);
  assert.ok(got.element === target || got.element === null, "a different element");
});

test("a duplicate inserted before the region does not take its place", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf(ORIGINAL);
  const target = at(page, 1);
  for (const [i, text] of ["An unrelated opening.", REFERENCE.probe, "An unrelated closing."].entries()) {
    page.doc.body.insert(page.doc.element("p", {}, text), i);
  }
  const got = resolve(ref, page.doc.body);
  assert.equal(got.element, target, got.reason);
});

test("losing a neighbour is not losing the region", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf(ORIGINAL);
  page.doc.body.remove(at(page, 0));
  assert.equal(resolve(ref, page.doc.body).element, at(page, 1));
});

test("a wrapper around the region is not a move, even with a duplicate elsewhere", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf(ORIGINAL);
  const target = at(page, 1);
  const wrapper = page.doc.element("div");
  page.doc.body.insert(wrapper, 1);
  wrapper.append(target);
  assert.equal(resolve(ref, page.doc.body).element, target);
  page.doc.body.append(page.doc.element("p", {}, "An appendix."), page.doc.element("p", {}, REFERENCE.probe));
  const got = resolve(ref, page.doc.body);
  assert.ok(got.element === target || got.element === null, "a different element");
});

test("rivals alike in every way but their place are refused", () => {
  const ref = mintAt(pageOf(ORIGINAL), 1);
  const page = pageOf([...ORIGINAL.slice(0, 3), ...ORIGINAL.slice(0, 3)]);
  refused(resolve(ref, page.doc.body), "ANCHOR_AMBIGUOUS", "ambiguous");
});

test("the words gone and the author's name still there is structure only", () => {
  const doc = new FakeDocument();
  const named = doc.element("p", { "data-review-region": "pitch" }, "The original sentence.");
  doc.body.append(doc.element("p", {}, "before"), named, doc.element("p", {}, "after"));
  const ref = unstamped(named, doc.body);
  assert.equal(ref.attr, "pitch");
  named.setText("A completely different sentence with none of the old words in it.");
  const got = resolve(ref, doc.body);
  refused(got, "ANCHOR_STRUCTURE_ONLY", "structure_only");
  assert.equal(got.considered, 0);
});

test("a drawing carrying the author's name does not count", () => {
  const doc = new FakeDocument();
  doc.body.append(doc.element("svg", { "data-review-region": "pitch" }), doc.element("p", {}, "other"));
  refused(resolve({ probe: "gone words", attr: "pitch" }, doc.body), "ANCHOR_NO_TEXT_MATCH", "no_text_match");
});

test("a page with no root refuses and never throws", () => {
  refused(resolve({ probe: "a paragraph" }, null), "ANCHOR_NO_TEXT_MATCH", "no_text_match");
  refused(resolve(choiceRef("pick"), null), "CHOICE_GROUP_GONE", "no group named pick is on this page");
  refused(
    resolve({ fingerprint: { tag: "main" } }, undefined, { placement: "start_of_container" }),
    "ANCHOR_NO_TEXT_MATCH",
    "no main on the page"
  );
  refused(resolve(null, null), "ANCHOR_NO_TEXT_MATCH", "no_text_match");
});

function imageRow(specs: readonly Readonly<Record<string, string>>[]): { doc: FakeDocument; images: FakeElement[] } {
  const doc = new FakeDocument();
  const images = specs.map((spec) => doc.element("img", spec));
  doc.body.append(
    doc.element("h2", {}, "1. Wordmark on its ink rectangle"),
    doc.element("div", {}, ...images.map((image) => doc.element("div", {}, image)))
  );
  return { doc, images };
}

test("three sibling images each resolve to their own image and are labelled apart", () => {
  const { doc, images } = imageRow([
    { src: "logo-a@2x.png", alt: "Square badge, 40% fill" },
    { src: "logo-b@2x.png", alt: "Square badge, 70% fill" },
    { src: "logo-c@2x.png", alt: "Square badge, full" }
  ]);
  const refs = images.map((image) => unstamped(image, doc.body));
  for (const [i, image] of images.entries()) {
    assert.equal(resolve(refs[i], doc.body).element, image, "image " + String(i));
  }
  assert.deepEqual(images.map((image) => descriptorFor(image, doc.body).name), ["logo-a@2x.png", "logo-b@2x.png", "logo-c@2x.png"]);
});

test("two images sharing one src are ambiguous, exactly as two identical rows are", () => {
  const { doc, images } = imageRow([{ src: "logo.png", alt: "Badge" }, { src: "logo.png", alt: "Badge" }]);
  const ref = unstamped(images[1] ?? doc.body, doc.body);
  assert.equal(ref.text_unique, false);
  refused(resolve(ref, doc.body), "ANCHOR_AMBIGUOUS", "ambiguous");
});

test("an image is found by what it is wherever it moves", () => {
  const gallery = (sources: readonly string[]): { doc: FakeDocument; images: FakeElement[] } =>
    imageRow(sources.map((src) => ({ src, alt: src + " alt" })));
  const before = gallery(["one.png", "two.png", "three.png"]);
  const ref = unstamped(before.images[1] ?? before.doc.body, before.doc.body);
  assert.equal(ref.probe_kind, "element");
  const after = gallery(["three.png", "two.png", "one.png"]);
  assert.equal(resolve(ref, after.doc.body).element, after.images[1]);
});

test("an embedded image is found again by what it is, and two that differ only at the end are two", () => {
  const data = (tail: string): string => "data:image/png;base64," + "A".repeat(20000) + tail;
  const { doc, images } = imageRow([{ src: data("FIRST"), alt: "Chart" }, { src: data("SECOND"), alt: "Chart" }]);
  const [first, second] = images;
  assert.ok(first && second);
  const one = unstamped(first, doc.body);
  const two = unstamped(second, doc.body);
  assert.notEqual(one.probe, two.probe);
  assert.equal(resolve(one, doc.body).element, first);
  assert.equal(resolve(two, doc.body).element, second);
});

test("a reference already on disk, with the whole source in its signature, still resolves", () => {
  const data = (tail: string): string => "data:image/png;base64," + "A".repeat(200) + tail;
  const { doc, images } = imageRow([{ src: data("LEGACY"), alt: "Chart 1" }, { src: data("OTHER"), alt: "Chart 2" }]);
  const stored = { probe: "img|src=" + data("LEGACY") + "|alt=Chart 1|srcset=", probe_kind: "element" };
  assert.equal(resolve(stored, doc.body).element, images[0]);
});

function italic(words: string): { doc: FakeDocument; p: FakeElement; em: FakeElement } {
  const doc = new FakeDocument();
  const em = doc.element("em", {}, words);
  const p = doc.element("p", {}, em);
  doc.body.append(doc.element("p", {}, "The paragraph above."), p, doc.element("p", {}, "The paragraph below."));
  return { doc, p, em };
}

test("a reference minted on a p binds the p, not the em holding all its words", () => {
  const ref = unstamped(italic("A").p, italic("A").doc.body);
  const origin = italic("A");
  const minted = unstamped(origin.p, origin.doc.body);
  assert.equal(minted.fingerprint.tag, "p");
  assert.ok(ref);
  const page = italic("A");
  assert.equal(resolve(minted, page.doc.body).element, page.p);
});

test("a reference minted on the em still binds the em", () => {
  const origin = italic("A");
  const ref = unstamped(origin.em, origin.doc.body);
  const page = italic("A");
  assert.equal(resolve(ref, page.doc.body).element, page.em);
});

test("the climb stops at an ancestor with other words", () => {
  const origin = italic("A");
  const ref = unstamped(origin.p, origin.doc.body);
  const doc = new FakeDocument();
  const em = doc.element("em", {}, "A");
  doc.body.append(doc.element("p", {}, "The paragraph above."), doc.element("p", {}, em, doc.element("span", {}, " and more")));
  assert.equal(resolve(ref, doc.body).element, em);
});

function wrapped(tag: string, words: string): { doc: FakeDocument; block: FakeElement; inner: FakeElement } {
  const doc = new FakeDocument();
  const inner = doc.element("em", {}, words);
  const block = doc.element(tag, {}, inner);
  doc.body.append(doc.element("main", {}, doc.element("p", {}, "Opening."), block));
  return { doc, block, inner };
}

test("the climb finds a block by its saved tag, or by its new tag once the reviewer changed it", () => {
  const origin = wrapped("p", "Say which week this is about.");
  const ref = unstamped(origin.block, origin.doc.body);
  const again = wrapped("p", "Say which week this is about.");
  assert.equal(resolve(ref, again.doc.body).element, again.block);
  assert.equal(resolve(ref, again.doc.body, { tagAfter: "H2" }).element, again.block);
  const retagged = wrapped("h2", "Say which week this is about.");
  assert.equal(resolve(ref, retagged.doc.body).element, retagged.inner);
  assert.equal(resolve(ref, retagged.doc.body, { tagAfter: "h2" }).element, retagged.block);
});

test("a reference with no saved tag does not climb", () => {
  const page = wrapped("p", "Words here.");
  assert.equal(resolve({ probe: "Words here." }, page.doc.body, { tagAfter: "p" }).element, page.inner);
});

function group(doc: FakeDocument, name: string, question: string, classes = "choice"): FakeElement {
  return doc.element("div", { class: classes, "data-choice": name }, doc.element("p", { class: "choice-q" }, question));
}

test("one group with the name binds, wherever it sits, and a moved group is found again", () => {
  const doc = new FakeDocument();
  const target = group(doc, "lesson", "Promote?", "wide choice");
  const bottom = doc.element("section");
  const top = doc.element("section", {}, target);
  doc.body.append(top, doc.element("p", {}, "between"), bottom);
  const got = resolve(choiceRef("lesson"), doc.body);
  assert.equal(got.element, target);
  assert.equal(got.via, "choice");
  assert.equal(got.reason, "the group named lesson");
  assert.equal(got.failureCode, null);
  bottom.append(target);
  assert.equal(resolve(choiceRef("lesson"), doc.body).element, target);
});

test("no group with the name refuses, and the words are never tried", () => {
  const doc = new FakeDocument();
  doc.body.append(doc.element("p", {}, "Promote?"), group(doc, "lesson-2", "Promote?"), doc.element("div", { "data-choice": "lesson" }));
  const got = resolve({ ...choiceRef("lesson"), probe: "Promote?" }, doc.body);
  refused(got, "CHOICE_GROUP_GONE", "no group named lesson is on this page");
  assert.equal(got.considered, 0);
  assert.equal(got.via, "choice");
});

test("two groups with the name refuse, and neither binds", () => {
  const doc = new FakeDocument();
  doc.body.append(group(doc, "lesson", "First?"), group(doc, "lesson", "Second?"));
  const got = resolve(choiceRef("lesson"), doc.body);
  refused(got, "CHOICE_GROUP_TWICE", "two groups on this page are named lesson");
  assert.equal(got.considered, 2);
});

test("a name off the grammar binds nothing, even if a group carries it", () => {
  const doc = new FakeDocument();
  doc.body.append(group(doc, "Has Caps", "Q?"));
  refused(resolve(choiceRef("Has Caps"), doc.body), "CHOICE_GROUP_GONE", "no group named Has Caps is on this page");
});

test("an ordinary reference never meets the choice rung", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "A sentence that appears exactly once on this page.");
  doc.body.append(p, group(doc, "lesson", "Q?"));
  const ref = unstamped(p, doc.body);
  const got = resolve(ref, doc.body);
  assert.equal(got.element, p);
  assert.equal(got.via, "words");
});

function notes(...blocks: ((doc: FakeDocument) => FakeElement)[]): { doc: FakeDocument; main: FakeElement } {
  const doc = new FakeDocument();
  const title = doc.element("h1", { "data-lahe-file-title": "file-name" }, "2026-09-28");
  const main = doc.element("main", {}, doc.element("div", { class: "hero" }, title), ...blocks.map((block) => block(doc)));
  doc.body.append(main);
  return { doc, main };
}

test("a start_of_container reference binds the page's one main, empty or with content", () => {
  const page = notes();
  const ref = unstamped(page.main, page.doc.body);
  const options = { placement: "start_of_container" };
  for (const again of [notes(), notes((doc) => doc.element("p", {}, "First thought, now placed."))]) {
    const got = resolve(ref, again.doc.body, options);
    assert.equal(got.element, again.main);
    assert.equal(got.via, "container");
    assert.equal(got.reason, "the page's one main");
    assert.equal(got.failureCode, null);
  }
  const placed = notes((doc) => doc.element("p", {}, "First thought, now placed."));
  assert.notEqual(resolve(ref, placed.doc.body).element, placed.main);
});

test("no main, or more than one, refuses without trying anything else", () => {
  const ref = { probe: "words", fingerprint: { tag: "MAIN" } };
  const options = { placement: "start_of_container" };
  const none = new FakeDocument();
  none.body.append(none.element("p", {}, "words"));
  refused(resolve(ref, none.body, options), "ANCHOR_NO_TEXT_MATCH", "no main on the page");
  const two = new FakeDocument();
  two.body.append(two.element("main", {}, "words"), two.element("main", {}, "words"));
  refused(resolve(ref, two.body, options), "ANCHOR_AMBIGUOUS", "more than one main");
});

test("a body reference binds the body, and a main scope binds itself", () => {
  const doc = new FakeDocument();
  assert.equal(resolve({ fingerprint: { tag: "body" } }, doc.body, { placement: "start_of_container" }).element, doc.body);
  const main = doc.element("main");
  assert.equal(resolve({ fingerprint: { tag: "main" } }, main, { placement: "start_of_container" }).element, main);
});

test("an after_anchor record whose anchor is gone stays lost, on a page with content or emptied", () => {
  const page = notes((doc) => doc.element("p", {}, "The paragraph written after."), (doc) => doc.element("p", {}, "Another one."));
  const anchored = page.main.elements[1];
  assert.ok(anchored);
  const ref = unstamped(anchored, page.doc.body);
  for (const later of [notes((doc) => doc.element("p", {}, "Another one.")), notes()]) {
    for (const placement of ["after_anchor", null, "start_of_container"]) {
      assert.equal(resolve(ref, later.doc.body, { placement }).bound, false);
    }
  }
});

function stamped(texts: readonly string[], stamps: readonly (string | null)[]): Page {
  const page = article(texts);
  for (const [i, stamp] of stamps.entries()) if (stamp) at(page, i).setAttribute("data-lahe-id", stamp);
  return page;
}

function fromElsewhere(element: number, stamp: string): Record<string, unknown> {
  return { ...mintAt(article(WORDS), element), stamp };
}

test("two elements carrying one stamp refuse, and the words are not tried", () => {
  const page = stamped([WORDS[0] ?? "", WORDS[1] ?? "", WORDS[1] ?? ""], [null, "e-twin", "e-twin"]);
  const got = resolve(fromElsewhere(1, "e-twin"), page.doc.body);
  refused(got, "ANCHOR_AMBIGUOUS", "two elements carry this id");
  assert.equal(got.considered, 2);
});

test("a stamp over other words refuses, and the words are not tried", () => {
  const page = stamped([WORDS[0] ?? "", WORDS[1] ?? ""], [null, "e-moved"]);
  const got = resolve(fromElsewhere(0, "e-moved"), page.doc.body);
  refused(got, "ANCHOR_NO_TEXT_MATCH", "the stamp points at different words");
  assert.equal(got.considered, 1);
});

test("a stamp over blank words refuses, and a stamp with no saved words binds", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", { "data-lahe-id": "e1" });
  doc.body.append(p);
  refused(resolve({ probe: "words", stamp: "e1" }, doc.body), "ANCHOR_NO_TEXT_MATCH", "the stamp points at different words");
  assert.equal(resolve({ stamp: "e1" }, doc.body).element, p);
});

test("a stamp over the right words binds it, by the stamp", () => {
  const page = stamped([WORDS[0] ?? "", WORDS[1] ?? ""], [null, "e-good"]);
  const got = resolve(fromElsewhere(1, "e-good"), page.doc.body);
  assert.equal(got.element, at(page, 1));
  assert.equal(got.via, "stamp");
  assert.equal(got.reason, "stamp");
});

test("a stamp on the scope itself is found", () => {
  const page = pageOf(WORDS);
  page.doc.body.setAttribute("data-lahe-id", "e-body");
  const ref = mint({ element: page.doc.body, root: page.doc.body });
  const got = resolve(ref, page.doc.body);
  assert.equal(got.element, page.doc.body);
  assert.equal(got.via, "stamp");
});

test("a stamp the page no longer has falls through to the words", () => {
  const page = article(WORDS);
  const got = resolve(fromElsewhere(1, "e-gone"), page.doc.body);
  assert.equal(got.element, at(page, 1));
  assert.equal(got.via, "words");
  const twice = article(["lead", WORDS[1] ?? "", "trail", "lead", WORDS[1] ?? "", "trail"]);
  refused(resolve({ probe: WORDS[1], stamp: "e-gone" }, twice.doc.body), "ANCHOR_AMBIGUOUS", "ambiguous");
});

test("queued comments all resolve, one edit removes a paragraph and the rest still land", () => {
  const page = article(WORDS);
  const refs = [...page.blocks.keys()].map((i) => mintAt(page, i));
  const again = article(WORDS);
  for (const [i, ref] of refs.entries()) assert.equal(resolve(ref, again.doc.body).element, again.blocks[i]);
  const after = article([...WORDS.slice(0, 1), ...WORDS.slice(2)]);
  assert.deepEqual(
    refs.map((ref) => resolve(ref, after.doc.body).element),
    [after.blocks[0], null, after.blocks[1], after.blocks[2]]
  );
});

test("swapped paragraphs keep their comments, and a moved one is followed", () => {
  const page = article(WORDS);
  const two = mintAt(page, 2);
  const swapped = article([WORDS[0] ?? "", WORDS[2] ?? "", WORDS[1] ?? "", WORDS[3] ?? ""]);
  assert.equal(resolve(two, swapped.doc.body).element, swapped.blocks[1]);
  assert.equal(resolve(mintAt(page, 1), swapped.doc.body).element, swapped.blocks[2]);
  const moved = article([WORDS[2] ?? "", WORDS[0] ?? "", WORDS[1] ?? "", WORDS[3] ?? ""]);
  assert.equal(resolve(two, moved.doc.body).element, moved.blocks[0]);
});

test("an edit taken back leaves the original words, and they bind again", () => {
  const ref = mintAt(article(WORDS), 2);
  const edited = article([WORDS[0] ?? "", WORDS[1] ?? "", "A change nobody wanted.", WORDS[3] ?? ""]);
  assert.equal(resolve(ref, edited.doc.body).element, null);
  const undone = article(WORDS);
  assert.equal(resolve(ref, undone.doc.body).element, undone.blocks[2]);
});

test("a wrapper around the passage inside its section is a non-event", () => {
  const ref = mintAt(article(WORDS), 2);
  const page = article(WORDS);
  const target = at(page, 2);
  const section = target.parentNode;
  assert.ok(section);
  const wrapper = page.doc.element("div", { class: "framework-wrapper" });
  section.append(wrapper);
  wrapper.append(target);
  assert.equal(resolve(ref, page.doc.body).element, target);
});

test("a copy somewhere else still binds the original, and a whole block repeated refuses", () => {
  const ref = mintAt(article(WORDS), 2);
  const nearCopy = article([WORDS[0] ?? "", WORDS[2] ?? "", WORDS[1] ?? "", WORDS[2] ?? "", WORDS[3] ?? ""]);
  assert.equal(resolve(ref, nearCopy.doc.body).element?.textContent, WORDS[2]);
  const block = WORDS.slice(1);
  const inBlock = mintAt(article(block), 1);
  refused(resolve(inBlock, article([...block, ...block]).doc.body), "ANCHOR_AMBIGUOUS", "ambiguous");
});

test("two comments on one element both survive an edit beside it", () => {
  const page = article(WORDS);
  const one = mintAt(page, 1);
  const two = mintAt(page, 1);
  const shifted = article([WORDS[0] ?? "", WORDS[1] ?? "", "A new paragraph.", WORDS[2] ?? "", WORDS[3] ?? ""]);
  assert.equal(resolve(one, shifted.doc.body).element, shifted.blocks[1]);
  assert.equal(resolve(two, shifted.doc.body).element, shifted.blocks[1]);
});

test("the words moved to another tag under another parent, and the write still lands", () => {
  const ref = mintAt(article(WORDS), 2);
  const doc = new FakeDocument();
  const target = doc.element("h3", { class: "pull__line" }, WORDS[2] ?? "");
  doc.body.append(doc.element("main", {}, doc.element("p", {}, WORDS[0] ?? ""), doc.element("aside", {}, target)));
  assert.equal(resolve(ref, doc.body).element, target);
});

test("an element that holds only part of the saved words is not a candidate", () => {
  const page = pageOf(["one two", "three"]);
  refused(resolve({ probe: "one two four" }, page.doc.body), "ANCHOR_NO_TEXT_MATCH", "no_text_match");
  assert.equal(resolve({ probe: "two" }, page.doc.body).element, at(page, 0));
});

test("context is read only when two or more candidates are found", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", {}, "only once");
  doc.body.append(doc.element("p", {}, "beside"), p);
  const one = doc.pageCalls(() => resolve({ probe: "only once", prefix: "beside", suffix: "x" }, doc.body));
  const none = doc.pageCalls(() => resolve({ probe: "nowhere at all", prefix: "beside", suffix: "x" }, doc.body));
  assert.ok(one <= none + 6, String(one) + " against " + String(none));
});

function catalogue(sections: number): FakeDocument {
  const doc = new FakeDocument().withWindow();
  for (let i = 0; i < sections; i += 1) {
    doc.body.append(
      doc.element("section", {},
        doc.element("h2", {}, "Section " + String(i)),
        doc.element("p", {}, "Words of section " + String(i) + "."),
        doc.element("img", { src: "shot-" + String(i) + ".png", alt: "shot" }),
        doc.element("div", { class: "choice", "data-choice": "pick-" + String(i) }, doc.element("p", {}, "Pick?"))
      )
    );
  }
  return doc;
}

function getAttributes(doc: FakeDocument, run: () => void): number {
  const before = doc.calls.getAttribute;
  run();
  return doc.calls.getAttribute - before;
}

test("one resolve reads at most twelve attributes for every element of the page", () => {
  const doc = catalogue(200);
  const elements = 200 * 6;
  for (const ref of [{ probe: "Words of section 7." }, { probe: "img|src=shot-9.png|alt=shot|srcset=", probe_kind: "element" }, choiceRef("pick-5")]) {
    const calls = getAttributes(doc, () => { assert.equal(resolve(ref, doc.body).bound, true); });
    assert.ok(calls <= 12 * elements, String(calls) + " for " + String(elements));
  }
});

for (const kind of ["words", "signature", "choice", "stamp"] as const) {
  test("in one reading, three hundred " + kind + " records read each element once, and nothing the second time", () => {
    const doc = catalogue(300);
    for (const [i, section] of doc.body.elements.entries()) section.setAttribute("data-lahe-id", "s" + String(i));
    const made = (count: number): unknown[] =>
      [...Array(count).keys()].map((i) => {
        if (kind === "words") return { probe: "Words of section " + String(i) + "." };
        if (kind === "signature") return { probe: "img|src=shot-" + String(i) + ".png|alt=shot|srcset=", probe_kind: "element" };
        if (kind === "choice") return choiceRef("pick-" + String(i));
        return { stamp: "s" + String(i) };
      });
    const refs = made(300);
    const run = (): void => {
      for (const ref of refs) assert.equal(resolve(ref, doc.body).bound, true);
    };
    withPageReading(doc, () => {
      const first = doc.pageCalls(run);
      assert.ok(first <= 12 * 300 * 6, String(first));
      assert.equal(doc.pageCalls(run), 0);
    });
  });
}

function rows(count: number): { doc: FakeDocument; items: FakeElement[] } {
  const doc = new FakeDocument();
  const items = [...Array(count).keys()].map(() => doc.element("li", { class: "row" }, "Approve / Deny"));
  doc.body.append(doc.element("ul", {}, ...items));
  return { doc, items };
}

test("with identical rows, resolve still reads at most twelve attributes an element", () => {
  const cost = (count: number): number => {
    const { doc } = rows(count);
    const stored = { probe: "Approve / Deny", prefix: "Approve / Deny", suffix: "Approve / Deny" };
    const calls = getAttributes(doc, () => { refused(resolve(stored, doc.body), "ANCHOR_AMBIGUOUS", "ambiguous"); });
    assert.ok(calls <= 12 * (count + 2), String(calls));
    return doc.calls.getAttribute + doc.calls.children + doc.calls.firstChild + doc.calls.textContent;
  };
  const small = cost(400);
  const large = cost(1600);
  assert.ok(large <= small * 4.5, String(small) + " then " + String(large));
});
