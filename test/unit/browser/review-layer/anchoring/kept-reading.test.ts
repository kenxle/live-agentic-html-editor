/*
 * read-when: Changing how long a page reading is kept between passes, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { resolve } from "../../../../../src/browser/review-layer/anchoring/anchor.ts";
import { headingOf, wordsOf } from "../../../../../src/browser/review-layer/anchoring/element-readers.ts";
import { keepPageReading, markupAsCompared, pageStampOf, textAsCompared } from "../../../../../src/browser/review-layer/anchoring/kept-reading.ts";
import type { KeptReading } from "../../../../../src/browser/review-layer/anchoring/kept-reading.ts";
import { mint } from "../../../../../src/browser/review-layer/anchoring/mint-reference.ts";
import type { PageChange } from "../../../../../src/browser/review-layer/anchoring/page-change.ts";
import { pageReadingOf, withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import { FakeDocument, FakeElement } from "../support/fake-page.ts";

let kept: KeptReading | null = null;

afterEach(() => {
  kept?.stop();
  kept = null;
});

function page(sections: number): { doc: FakeDocument; main: FakeElement; blocks: FakeElement[] } {
  const doc = new FakeDocument().withWindow();
  const blocks: FakeElement[] = [];
  const main = doc.element("main");
  for (let i = 0; i < sections; i += 1) {
    const block = doc.element("p", { id: "p" + String(i) }, "Words of ", doc.element("em", {}, "block " + String(i)), " here.");
    blocks.push(block);
    main.append(doc.element("section", {}, doc.element("h2", {}, "Title " + String(i)), block));
  }
  doc.body.append(main);
  return { doc, main, blocks };
}

function keep(root: FakeElement): void {
  kept = keepPageReading(root);
  assert.ok(kept);
}

function saved(i: number): { readonly probe: string } {
  return { probe: "Words of block " + String(i) + " here." };
}

function at<T>(list: readonly T[], i: number): T {
  const found = list[i];
  assert.ok(found);
  return found;
}

test("a kept reading serves every caller with its scope, and one session joins it", () => {
  const { doc } = page(3);
  keep(doc.body);
  const reading = pageReadingOf(doc.body);
  assert.equal(pageReadingOf(doc.body), reading);
  withPageReading(doc, () => { assert.equal(pageReadingOf(doc.body), reading); });
  assert.equal(doc.watchers.size, 1);
  assert.equal(pageReadingOf(doc.body), reading);
});

test("a page with no window keeps nothing", () => {
  const doc = new FakeDocument();
  assert.equal(keepPageReading(doc.body), null);
  assert.equal(pageStampOf(doc.body), null);
  assert.equal(keepPageReading(null), null);
});

test("stopping disconnects the observer and ends the reading, and keeping again replaces the one before", () => {
  const { doc } = page(3);
  keep(doc.body);
  const first = pageReadingOf(doc.body);
  const other = page(2).doc;
  kept = keepPageReading(other);
  assert.equal(doc.watchers.size, 0);
  assert.equal(other.watchers.size, 1);
  assert.notEqual(pageReadingOf(doc.body), first);
  kept?.stop();
  assert.equal(other.watchers.size, 0);
  assert.notEqual(pageReadingOf(other.body), pageReadingOf(other.body));
});

test("stopping one that was replaced leaves the one that replaced it", () => {
  const { doc } = page(2);
  const first = keepPageReading(doc.body);
  keep(doc.body);
  first?.stop();
  assert.equal(doc.watchers.size, 1);
  assert.equal(pageReadingOf(doc.body), pageReadingOf(doc.body));
});

for (const size of [20, 200]) {
  test("on a page of " + String(size) + " sections, asking again reads nothing, and a changed block is all that is read", () => {
    const { doc, blocks } = page(size);
    keep(doc.body);
    const askAll = (): void => {
      blocks.forEach((block, i) => { assert.equal(resolve(saved(i), doc.body).element, block); });
    };
    askAll();
    doc.endTask();
    const again = doc.pageCalls(askAll);
    assert.equal(again, 0);
    at(blocks, 5).append(" More.");
    const calls = doc.pageCalls(askAll);
    assert.ok(calls > 0 && calls <= 12, String(calls));
  });

  test("on a page of " + String(size) + " sections, one block written anew is all that is read", () => {
    const { doc, blocks } = page(size);
    keep(doc.body);
    for (const i of blocks.keys()) resolve(saved(i), doc.body);
    const old = at(blocks, 7);
    const fresh = doc.element("p", {}, "Words of block 7 here.");
    old.parentNode?.insert(fresh, 1);
    old.parentNode?.remove(old);
    const calls = doc.pageCalls(() => { assert.equal(resolve(saved(7), doc.body).element, fresh); });
    assert.ok(calls <= 24, String(calls));
  });

  test("on a page of " + String(size) + " sections already read, a new reference reads its own place only", () => {
    const { doc, blocks } = page(size);
    keep(doc.body);
    mint({ element: at(blocks, 3), root: doc });
    let stored: unknown = null;
    const calls = doc.pageCalls(() => { stored = mint({ element: at(blocks, 9), root: doc }); });
    assert.equal(resolve(stored, doc.body).element, blocks[9]);
    assert.ok(calls <= 60, String(calls));
  });
}

test("attributes nothing depends on leave every place as it was", () => {
  const { doc, blocks } = page(10);
  keep(doc.body);
  const before = pageStampOf(doc.body);
  at(blocks, 1).setAttribute("class", "seen");
  at(blocks, 2).setAttribute("style", "color: red");
  const after = pageStampOf(doc.body);
  assert.equal(after?.places, before?.places);
  assert.notEqual(after?.page, before?.page);
});

test("what a block says and its markup are read again after any change in it, and in no other block", () => {
  const { doc, blocks } = page(4);
  keep(doc.body);
  const [first, second] = [at(blocks, 0), at(blocks, 1)];
  const read = (element: FakeElement): string => textAsCompared(element) + "|" + markupAsCompared(element);
  read(first);
  read(second);
  first.elements[0]?.setAttribute("data-lahe-protected", "");
  assert.equal(markupAsCompared(first), first.innerHTML);
  first.elements[0]?.setText("other");
  assert.equal(textAsCompared(first), "Words of other here.");
  assert.equal(doc.pageCalls(() => read(second)), 0);
});

test("an element that is not on the page is read anew each time, since nobody sees it change", () => {
  const { doc } = page(2);
  keep(doc.body);
  const loose = doc.element("p", {}, "first");
  assert.equal(wordsOf(loose), "first");
  assert.equal(textAsCompared(loose), "first");
  at(loose.childNodes, 0).data = "second";
  assert.equal(wordsOf(loose), "second");
  assert.equal(textAsCompared(loose), "second");
});

test("a block changed while it was off the page is read anew when it is back in its place", () => {
  const { doc, blocks } = page(4);
  keep(doc.body);
  const block = at(blocks, 2);
  assert.equal(resolve(saved(2), doc.body).element, block);
  assert.equal(resolve({ probe: "written while away" }, doc.body).bound, false);
  const section = block.parentNode;
  section?.remove(block);
  doc.endTask();
  const long = "Filler on either side. ".repeat(60);
  at(block.childNodes, 0).data = long + "Was written while away. " + long;
  section?.insert(block, 1);
  doc.endTask();
  assert.equal(resolve({ probe: "written while away" }, doc.body).element, block);
  assert.equal(resolve(saved(2), doc.body).bound, false);
});

test("a body that is swapped gives a reading of the new one, before and after the task ends", () => {
  for (const isTaskOver of [true, false]) {
    const doc = page(3).doc;
    let body: FakeElement = doc.body;
    const root = { firstElementChild: null, defaultView: doc.defaultView, get body(): FakeElement { return body; } };
    kept = keepPageReading(root);
    const old = pageReadingOf(body);
    body = doc.element("body", {}, doc.element("p", {}, "the new page"));
    if (isTaskOver) doc.endTask();
    assert.notEqual(pageReadingOf(body), old);
    assert.equal(pageReadingOf(body).words(body), "the new page");
    assert.equal(pageReadingOf(body), pageReadingOf(body));
    kept?.stop();
  }
});

test("listeners hear every change once, whoever takes it", () => {
  const { doc, blocks } = page(3);
  keep(doc.body);
  const heard: PageChange[] = [];
  kept?.onChanges((changes) => heard.push(...changes));
  at(blocks, 0).setAttribute("style", "x");
  pageReadingOf(doc.body);
  at(blocks, 0).setAttribute("style", "y");
  kept?.takeChanges();
  at(blocks, 0).setAttribute("style", "z");
  doc.endTask();
  doc.endTask();
  assert.equal(heard.length, 3);
});

test("a change inside a drawing asks for no words again", () => {
  const { doc, main, blocks } = page(30);
  const line = doc.element("text", {}, "1");
  main.append(doc.element("figure", {}, doc.element("svg", {}, line)));
  keep(doc.body);
  for (const i of blocks.keys()) resolve(saved(i), doc.body);
  line.setText("2");
  const calls = doc.pageCalls(() => {
    for (const i of blocks.keys()) resolve(saved(i), doc.body);
    headingOf(at(blocks, 1), doc.body);
  });
  assert.ok(calls <= 40, String(calls));
});
