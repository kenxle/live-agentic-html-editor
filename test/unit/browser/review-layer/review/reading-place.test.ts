/*
 * read-when: Changing how Lahe's own reload keeps the reader's place, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { blockCandidates } from "../../../../../src/browser/review-layer/review/reload/block-scan.ts";
import {
  VIEWPORT_MARKER_KEY,
  findUniqueBlock,
  giveScrollingBack,
  lastReloadRestore,
  restoreViewportAfterReload,
  saveViewportForReload,
  topBlockAnchor
} from "../../../../../src/browser/review-layer/review/reload/reading-place.ts";
import { tabStorage } from "./fake-tab.ts";
import { scrollPage } from "./fake-scroll.ts";

export function domTypesFit(win: Window): void {
  saveViewportForReload(win, "review-1", blockCandidates(win.document));
  restoreViewportAfterReload(win, "review-1");
  giveScrollingBack(win);
}

test("the marker is exact to address and review, and switches the browser's own restoring off", () => {
  const h = scrollPage();
  assert.equal(saveViewportForReload(h.window, "review-1"), true);
  assert.equal(
    h.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY),
    JSON.stringify({ version: 1, exactHref: "http://a.test/doc.html", review: "review-1", x: 31, y: 907 })
  );
  assert.deepEqual(h.timeline, ["restoration:manual"]);
});

test("the reload consumes it once, scrolls, and hands scrolling back at pageshow", () => {
  const h = scrollPage();
  saveViewportForReload(h.window, "review-1");
  h.timeline.length = 0;
  assert.equal(restoreViewportAfterReload(h.window, "review-1"), true);
  assert.deepEqual(h.timeline, ["restoration:manual", "scroll:31,907:instant"]);
  assert.deepEqual(lastReloadRestore(), { byBlock: false, text: null, offset: null });
  h.pageShow();
  assert.deepEqual(h.timeline.at(-1), "restoration:auto");
  assert.equal(restoreViewportAfterReload(h.window, "review-1"), false);
});

test("the reader's block is put back where it was, and scrolling stays manual for the settling", () => {
  const before = scrollPage({ words: ["above", "the passage"] });
  before.place(0, -40);
  before.place(1, 120);
  assert.deepEqual(topBlockAnchor(before.window, blockCandidates(before.window.document)), { text: "the passage", offset: 120 });
  saveViewportForReload(before.window, "review-1");

  const after = scrollPage({ words: ["new", "above", "the passage"], tab: before.window.sessionStorage, y: 0 });
  after.place(2, 500);
  assert.equal(restoreViewportAfterReload(after.window, "review-1"), true);
  assert.deepEqual(lastReloadRestore(), { byBlock: true, text: "the passage", offset: 120 });
  assert.deepEqual(after.timeline, ["restoration:manual", "scroll:31,380:instant", "timer:2500"]);
  after.runTimers();
  after.pageShow();
  assert.deepEqual(after.timeline.at(-1), "restoration:auto");
});

test("words found never or twice fall back to the pixels", () => {
  const before = scrollPage({ words: ["the passage"] });
  saveViewportForReload(before.window, "review-1");
  const after = scrollPage({ words: ["the passage", "the passage"], tab: before.window.sessionStorage, y: 0 });
  restoreViewportAfterReload(after.window, "review-1");
  assert.equal(after.timeline[1], "scroll:31,907:instant");
  assert.equal(findUniqueBlock(blockCandidates(after.window.document), "the passage"), null);
  assert.equal(findUniqueBlock(blockCandidates(after.window.document), "nowhere"), null);
});

test("an address with a fragment keeps the browser's own scrolling, going out and coming in", () => {
  const out = scrollPage({ hash: "#details" });
  assert.equal(saveViewportForReload(out.window, "review-1"), false);
  assert.equal(out.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY), null);
  assert.deepEqual(out.timeline, ["restoration:auto"]);

  const first = scrollPage();
  saveViewportForReload(first.window, "review-1");
  const into = scrollPage({ hash: "#details", tab: first.window.sessionStorage });
  assert.equal(restoreViewportAfterReload(into.window, "review-1"), false);
  assert.deepEqual(into.timeline, ["restoration:auto"]);
  assert.equal(into.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY), null);
});

test("another address, another review, and back or forward consume without scrolling", () => {
  const cases = [
    { href: "http://a.test/doc.html?new=1" },
    { review: "review-2" },
    { navigationType: "back_forward" }
  ];
  for (const example of cases) {
    const first = scrollPage();
    saveViewportForReload(first.window, "review-1");
    const next = scrollPage({ ...example, tab: first.window.sessionStorage });
    assert.equal(restoreViewportAfterReload(next.window, example.review ?? "review-1"), false);
    assert.deepEqual(next.timeline, ["restoration:auto"], JSON.stringify(example));
    assert.equal(next.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY), null);
  }
});

test("a load with no marker leaves the browser's scrolling as the page set it", () => {
  const h = scrollPage();
  assert.equal(restoreViewportAfterReload(h.window, "review-1"), false);
  assert.deepEqual(h.timeline, []);
});

test("a storage that refuses leaves the browser's own reload", () => {
  const h = scrollPage({ tab: tabStorage(true) });
  assert.equal(saveViewportForReload(h.window, "review-1"), false);
  assert.equal(restoreViewportAfterReload(h.window, "review-1"), false);
  assert.deepEqual(h.timeline, []);
});

test("a scroll position that is no number is not kept", () => {
  const h = scrollPage();
  h.window.scrollX = Number.NaN;
  assert.equal(saveViewportForReload(h.window, "review-1"), false);
  assert.equal(h.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY), null);
  assert.deepEqual(h.timeline, []);
});

test("an empty stored value is dropped and leaves the browser's scrolling alone", () => {
  const h = scrollPage();
  h.window.sessionStorage.setItem(VIEWPORT_MARKER_KEY, "");
  assert.equal(restoreViewportAfterReload(h.window, "review-1"), false);
  assert.equal(h.window.sessionStorage.getItem(VIEWPORT_MARKER_KEY), null);
  assert.deepEqual(h.timeline, []);
});
