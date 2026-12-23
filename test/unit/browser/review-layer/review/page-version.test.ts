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

test("a file written again at every request ends its reloads after three", () => {
  const storage = tabStorage();
  const seen: string[] = [];
  for (let visit = 0; visit < 6; visit += 1) {
    const page = load(storage, null, ASKED + visit * 10000);
    const answer = page.see(new Date(ASKED + visit * 10000 + 500).toISOString());
    seen.push(answer);
    if (answer === "newer") page.leaving();
  }
  assert.deepEqual(seen, ["newer", "newer", "newer", "first", "first", "first"]);
});

test("a load that is up to date, or a rebuild seen by a poll, starts the count of three again", () => {
  for (const between of ["up to date", "seen by a poll"]) {
    const storage = tabStorage();
    let at = ASKED;
    const behind = (): string => {
      at += 10000;
      const page = load(storage, null, at);
      const answer = page.see(new Date(at + 500).toISOString());
      if (answer === "newer") page.leaving();
      return answer;
    };
    assert.deepEqual([behind(), behind(), behind()], ["newer", "newer", "newer"]);
    at += 10000;
    const page = load(storage, null, at);
    assert.equal(page.see(new Date(at - 500).toISOString()), "first");
    if (between === "seen by a poll") {
      assert.equal(page.see(new Date(at + 5000).toISOString()), "newer");
      page.leaving();
    }
    assert.equal(behind(), "newer", between);
  }
});

test("a tab that can remember nothing never reloads for a first time", () => {
  assert.equal(load(tabStorage(true)).see(AFTER), "first");
});

test("a browser clock that stood still while the computer slept does not make an old file look new", () => {
  const storage = tabStorage();
  const threeHoursBehind = ASKED - 3 * 60 * 60 * 1000;
  const page = createPageVersion(fakeTab({ storage, askedAt: ASKED, timeOrigin: threeHoursBehind }));
  assert.equal(page.see(BEFORE), "first");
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
