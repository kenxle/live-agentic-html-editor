/*
 * read-when: Changing how a page finds out that it shows an old version of its document, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPageVersion } from "../../../../../src/browser/review-layer/review/reload/page-version.ts";
import type { PageVersion, VersionPage } from "../../../../../src/browser/review-layer/review/reload/page-version.ts";
import { fakeTab, tabStorage } from "./fake-tab.ts";
import type { FakeTabStorage } from "./fake-tab.ts";

export function domTypesFit(win: Window): PageVersion {
  return createPageVersion(win);
}

const BEFORE = "2026-01-01T09:00:00.000Z";
const ASKED = Date.parse("2026-01-01T10:00:00.000Z");
const AFTER = "2026-01-01T10:00:01.000Z";
const LATER = "2026-01-01T10:00:02.000Z";

function load(storage: FakeTabStorage, drawn: string | null = null, askedAt = ASKED): PageVersion {
  const page: VersionPage = {
    ...fakeTab({ storage, askedAt }),
    document: {
      querySelector: (selector) =>
        drawn !== null && selector.includes("lahe-drawn-from") ? { getAttribute: () => drawn } : null
    }
  };
  return createPageVersion(page);
}

test("a page that says its version is behind at the first different time", () => {
  const version = load(tabStorage(), BEFORE);
  assert.equal(version.current(), BEFORE);
  assert.equal(version.see(BEFORE), "same");
  assert.equal(version.see(AFTER), "newer");
  assert.equal(version.current(), AFTER);
});

test("with no tag, a first time from before the page was asked for is the version", () => {
  const version = load(tabStorage());
  assert.equal(version.see(BEFORE), "first");
  assert.equal(version.see(BEFORE), "same");
  assert.equal(version.see(AFTER), "newer");
});

test("with no tag, a first time later than the page's request says it is already behind", () => {
  const version = load(tabStorage());
  assert.equal(version.see(AFTER), "newer");
  assert.equal(version.current(), AFTER);
});

test("the same later time does not reload a second time, and a later one still does", () => {
  const storage = tabStorage();
  const first = load(storage);
  first.see(AFTER);
  first.leaving();
  assert.equal(load(storage).see(AFTER), "first");
  assert.equal(load(storage).see(LATER), "newer");
});

test("a time in the future reloads once", () => {
  const storage = tabStorage();
  const future = "2030-01-01T00:00:00.000Z";
  const first = load(storage);
  assert.equal(first.see(future), "newer");
  first.leaving();
  assert.equal(load(storage).see(future), "first");
});

test("a tagged page that comes back at the version it reloaded from starts from the first time heard", () => {
  const storage = tabStorage();
  const first = load(storage, BEFORE);
  assert.equal(first.see("2030-01-01T00:00:00.000Z"), "newer");
  first.leaving();
  const again = load(storage, BEFORE);
  assert.equal(again.current(), null);
  assert.equal(again.see("2030-01-01T00:00:00.000Z"), "first");
});

test("no time says nothing, and a page that cannot say when it was asked for starts from the first", () => {
  const version = load(tabStorage(), BEFORE);
  for (const nothing of [null, undefined, "", 5]) assert.equal(version.see(nothing), "same");
  assert.equal(version.current(), BEFORE);
  assert.equal(createPageVersion(fakeTab()).see(AFTER), "first");
  assert.equal(createPageVersion(null).see(AFTER), "first");
  assert.doesNotThrow(() => {
    load(tabStorage(true), BEFORE).leaving();
  });
});
