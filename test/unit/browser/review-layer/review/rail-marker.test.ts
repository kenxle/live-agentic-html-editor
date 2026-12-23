/*
 * read-when: Changing what the rail keeps over a reload that Lahe starts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RAIL_MARKER_KEY,
  restoreRailAfterReload,
  saveRailForReload
} from "../../../../../src/browser/review-layer/review/reload/rail-marker.ts";
import type { RailState } from "../../../../../src/browser/review-layer/rail/rail-types.ts";
import { fakeTab } from "./fake-tab.ts";

const STATE: RailState = { collapsed: false, tab: "done", scroll: 240, focused: "c_7fa2" };

test("the rail marker is one key of its own, in the stored shape of before", () => {
  const win = fakeTab();
  assert.equal(saveRailForReload(win, "review-1", STATE), true);
  assert.deepEqual([...win.sessionStorage.values.keys()], [RAIL_MARKER_KEY]);
  assert.equal(
    win.sessionStorage.getItem(RAIL_MARKER_KEY),
    JSON.stringify({
      version: 1,
      exactHref: "http://a.test/doc.html",
      review: "review-1",
      collapsed: false,
      tab: "done",
      scroll: 240,
      focused: "c_7fa2"
    })
  );
});

test("the marker is consumed once", () => {
  const win = fakeTab();
  saveRailForReload(win, "review-1", STATE);
  assert.deepEqual(restoreRailAfterReload(win, "review-1"), STATE);
  assert.equal(restoreRailAfterReload(win, "review-1"), null);
});

test("a marker from another page, another review, or a back or forward is not applied", () => {
  const first = fakeTab();
  saveRailForReload(first, "review-1", STATE);
  const other = fakeTab({ storage: first.sessionStorage, href: "http://a.test/doc.html?x=1" });
  assert.equal(restoreRailAfterReload(other, "review-1"), null);

  saveRailForReload(first, "review-1", STATE);
  assert.equal(restoreRailAfterReload(first, "review-2"), null);

  saveRailForReload(first, "review-1", STATE);
  const back = fakeTab({ storage: first.sessionStorage, navigationType: "back_forward" });
  assert.equal(restoreRailAfterReload(back, "review-1"), null);
});

test("stored fields of the wrong kind fall back one by one", () => {
  const win = fakeTab();
  const stored = { version: 1, exactHref: win.location.href, review: "review-1", tab: "nonsense", scroll: "12" };
  win.sessionStorage.setItem(RAIL_MARKER_KEY, JSON.stringify(stored));
  assert.deepEqual(restoreRailAfterReload(win, "review-1"), { collapsed: false, tab: null, scroll: 0, focused: null });
});

test("nothing to say and nowhere to say it are quiet", () => {
  assert.equal(saveRailForReload({}, "review-1", STATE), false);
  assert.equal(restoreRailAfterReload(fakeTab(), "review-1"), null);
});
