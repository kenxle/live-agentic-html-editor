/*
 * read-when: Changing how what the agent changed is told from what the page changes by itself, or when one of these tests fails.
 * not-for: How a change is painted; see test/browser/change_highlight.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { blockCandidates } from "../../../../../src/browser/review-layer/review/reload/block-scan.ts";
import {
  BLOCK_SNAPSHOT_KEY,
  SNAPSHOT_MAX_BLOCKS,
  SNAPSHOT_MAX_BYTES,
  diffBlockTexts,
  isExcludedBlock,
  looksLikeACounter,
  noteStableBlocks,
  saveBlockSnapshot,
  selfChangingBlocks,
  stableBlocks,
  takeBlockSnapshot
} from "../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import type { BlockSnapshot } from "../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import { MAX_TAGS_SCANNED } from "../../../../../src/browser/review-layer/review/reload/block-scan.ts";
import { fakeTab } from "./fake-tab.ts";
import type { FakeTab } from "./fake-tab.ts";
import { TreeDocument } from "./fake-tree.ts";

function page(words: readonly string[], tab: FakeTab = fakeTab()): FakeTab & { readonly document: TreeDocument } {
  const document = new TreeDocument();
  document.body.add(document.element("main").add(...words.map((text) => document.element("p", text))));
  return { ...tab, document };
}

function save(win: ReturnType<typeof page>, review = "review-1"): boolean {
  return saveBlockSnapshot(win, review, blockCandidates(win.document));
}

function snapshot(texts: readonly string[], paths: readonly string[] = [], excluded: readonly string[] = []): BlockSnapshot {
  return { texts, excludedPaths: new Set(paths), excludedTexts: new Set(excluded) };
}

test("a block whose words are new is a change, counted with repeats, and a moved or removed one is not", () => {
  assert.deepEqual(diffBlockTexts(snapshot(["one", "two", "three"]), ["two", "three", "one", "brand new"]), [3]);
  assert.deepEqual(diffBlockTexts(snapshot(["said once"]), ["said once", "said once"]), [1]);
  assert.deepEqual(diffBlockTexts(snapshot(["one", "two", "three"]), ["one", "three"]), []);
  assert.deepEqual(diffBlockTexts(snapshot(["__proto__"]), ["__proto__", "constructor"]), [1]);
});

test("no old page means no marks", () => {
  assert.deepEqual(diffBlockTexts(null, ["one"]), []);
  assert.deepEqual(diffBlockTexts(snapshot([]), ["one", "two"]), []);
  assert.deepEqual(diffBlockTexts(snapshot(["one"]), []), []);
});

test("a block that moved between two readings of one page is changing by itself", () => {
  const moving = selfChangingBlocks(["a paragraph", "12:04", "slide 3"], ["a paragraph", "12:01", "slide 3"]);
  assert.deepEqual(moving, { indexes: [1], texts: ["12:04", "12:01"] });
  assert.deepEqual(selfChangingBlocks(["one", "two"], ["a banner", "one", "two"]).indexes, [0, 1, 2]);
  assert.deepEqual(selfChangingBlocks(null, ["one"]), { indexes: [], texts: [] });
});

test("a block the old page was changing is left alone by its place and by its words", () => {
  const before = snapshot(["a paragraph"], ["MAIN[0]/P[1]"], ["Recalculating the pace band."]);
  assert.equal(isExcludedBlock(before, "Recalculating once more.", "MAIN[0]/P[1]"), true);
  assert.equal(isExcludedBlock(before, "Recalculating the pace band.", "MAIN[0]/P[9]"), true);
  assert.equal(isExcludedBlock(before, "the agent added this", "MAIN[0]/P[2]"), false);
  assert.equal(isExcludedBlock(null, "the agent added this", ""), false);
});

test("a short counter is never a change, and a sentence is", () => {
  for (const text of ["12:04", "3 / 40", "87%", "2 of 9", "0:09", "1,204"]) {
    assert.equal(looksLikeACounter(text), true, text);
    assert.equal(isExcludedBlock(null, text, ""), true, text);
  }
  for (const text of ["The third week is where it shows.", "Week 3 of the plan", "", "chapter", "1234567890123"]) {
    assert.equal(looksLikeACounter(text), false, text);
  }
});

test("the reading taken when the page settled is kept as a copy", () => {
  const texts = ["a"];
  noteStableBlocks(texts);
  texts.push("b");
  assert.deepEqual(stableBlocks(), ["a"]);
  assert.equal(noteStableBlocks(null), null);
  assert.equal(stableBlocks(), null);
});

test("the old page is stored with what it was changing, in the shape of before, and read once", () => {
  noteStableBlocks(["first block", "12:04:00 and counting"]);
  const win = page(["first block", "12:03:59 and counting"]);
  assert.equal(save(win), true);
  assert.equal(
    win.sessionStorage.getItem(BLOCK_SNAPSHOT_KEY),
    JSON.stringify({
      version: 1,
      exactHref: "http://a.test/doc.html",
      review: "review-1",
      reason: "target_mtime",
      texts: ["first block", "12:03:59 and counting"],
      excludedPaths: ["MAIN[0]/P[1]"],
      excludedTexts: ["12:04:00 and counting", "12:03:59 and counting"]
    })
  );
  assert.deepEqual(takeBlockSnapshot(win, "review-1"), {
    texts: ["first block", "12:03:59 and counting"],
    excludedPaths: new Set(["MAIN[0]/P[1]"]),
    excludedTexts: new Set(["12:04:00 and counting", "12:03:59 and counting"])
  });
  assert.equal(takeBlockSnapshot(win, "review-1"), null);
  noteStableBlocks(null);
});

test("another review, address, reason, or a back or forward gives no snapshot", () => {
  const win = page(["first block"]);
  save(win);
  assert.equal(takeBlockSnapshot(win, "review-2"), null);

  save(win);
  assert.equal(takeBlockSnapshot(fakeTab({ storage: win.sessionStorage, href: "http://a.test/other.html" }), "review-1"), null);

  save(win);
  assert.equal(takeBlockSnapshot(fakeTab({ storage: win.sessionStorage, navigationType: "back_forward" }), "review-1"), null);

  const healed = { version: 1, exactHref: win.location.href, review: "review-1", reason: "heal", texts: ["a"] };
  win.sessionStorage.setItem(BLOCK_SNAPSHOT_KEY, JSON.stringify(healed));
  assert.equal(takeBlockSnapshot(win, "review-1"), null);
});

test("stored lists of the wrong kind are dropped", () => {
  const win = page([]);
  const stored = { version: 1, exactHref: win.location.href, review: "review-1", reason: "target_mtime" };
  win.sessionStorage.setItem(BLOCK_SNAPSHOT_KEY, JSON.stringify({ ...stored, texts: "a" }));
  assert.equal(takeBlockSnapshot(win, "review-1"), null);
  win.sessionStorage.setItem(BLOCK_SNAPSHOT_KEY, JSON.stringify({ ...stored, texts: ["a", 3], excludedPaths: 4 }));
  assert.deepEqual(takeBlockSnapshot(win, "review-1"), snapshot(["a", ""]));
});

function lines(count: number): string[] {
  return [...Array(count).keys()].map((i) => "line " + String(i));
}

test("a page over a cap stores nothing and takes the older snapshot with it", () => {
  const atCap = page(lines(SNAPSHOT_MAX_BLOCKS));
  assert.equal(save(atCap), true);

  const tooManyBlocks = page(lines(SNAPSHOT_MAX_BLOCKS + 1), atCap);
  assert.equal(save(tooManyBlocks), false);
  assert.equal(atCap.sessionStorage.getItem(BLOCK_SNAPSHOT_KEY), null);

  save(atCap);
  assert.equal(save(page(["x".repeat(SNAPSHOT_MAX_BYTES + 1)], atCap)), false);
  assert.equal(atCap.sessionStorage.getItem(BLOCK_SNAPSHOT_KEY), null);

  save(atCap);
  assert.equal(save(page([], atCap)), false);
  assert.equal(atCap.sessionStorage.getItem(BLOCK_SNAPSHOT_KEY), null);
});

test("a page scanned only in part is not compared", () => {
  const win = page(["words"]);
  win.document.body.add(...[...Array(MAX_TAGS_SCANNED).keys()].map(() => win.document.element("div")));
  assert.equal(save(win), false);
  assert.equal(win.sessionStorage.getItem(BLOCK_SNAPSHOT_KEY), null);
});
