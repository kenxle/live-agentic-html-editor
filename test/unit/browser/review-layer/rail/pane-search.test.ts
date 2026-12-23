/*
 * read-when: A test of narrowing a pane to words fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaneSearch, searchEmptyText, searchMatches } from "../../../../../src/browser/review-layer/rail/pane-search.ts";
import type { PaneSearch } from "../../../../../src/browser/review-layer/rail/pane-search.ts";

export function domTypesFit(win: Window & typeof globalThis, pane: HTMLElement): PaneSearch {
  const search = createPaneSearch(win, () => undefined);
  search.watch(pane);
  return search;
}

test("a search matches the words, ignoring case and runs of spaces", () => {
  assert.equal(searchMatches("Shorten   this\nheading", "this heading"), true);
  assert.equal(searchMatches("Shorten this heading", "SHORTEN"), true);
  assert.equal(searchMatches("Shorten this heading", "footer"), false);
  assert.equal(searchMatches(null, "a"), false);
  assert.equal(searchMatches("anything", "   "), true);
  assert.equal(searchEmptyText("tail"), "Nothing here matches “tail”.");
});
