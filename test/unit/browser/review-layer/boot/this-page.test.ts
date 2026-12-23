/*
 * read-when: A record carries the wrong page, or a client-side move is read as the same page.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createThisPage } from "../../../../../src/browser/review-layer/boot/this-page.ts";
import type { PageAddresses, ThisPage } from "../../../../../src/browser/review-layer/boot/this-page.ts";
import { record } from "../support/store-fixtures.ts";

const NO_ADDRESSES: PageAddresses = { aliases: [], pathAliases: [], spellings: [] };

function browser(address: string, addresses: PageAddresses = NO_ADDRESSES) {
  let at = new URL(address);
  let title = "First";
  const page: ThisPage = createThisPage({ location: () => at, title: () => title, addresses });
  return {
    page,
    goTo: (next: string, named: string = title) => {
      at = new URL(next, at);
      title = named;
    }
  };
}

const madeOn = (origin: string, path: string) => record("a note", { page_origin: origin, page_path: path });

test("the page is what the address says, and stays so until a move is asked about", () => {
  const { page, goTo } = browser("http://app.test/first");
  assert.equal(page.now().path, "/first");
  assert.equal(page.now().seq, 1);
  goTo("/second", "Second");
  assert.equal(page.now().path, "/first", "nothing on screen is judged by a page nobody has moved to yet");
  assert.equal(page.look().path, "/second");
  assert.equal(page.look().title, "Second");
  assert.equal(page.now().path, "/first", "looking is not moving");
  assert.equal(page.moved(), true);
  assert.equal(page.now().path, "/second");
  assert.equal(page.now().title, "Second");
  assert.equal(page.moved(), false);
});

test("a query or a fragment is not another page", () => {
  const { page, goTo } = browser("http://app.test/first");
  goTo("/first?tab=2#top");
  assert.equal(page.moved(), false);
});

test("a record belongs to the page it was made on, and to no other", () => {
  const { page, goTo } = browser("http://app.test/first");
  const here = madeOn("http://app.test", "/first");
  const there = madeOn("http://app.test", "/second");
  assert.equal(page.holds(here), true);
  assert.equal(page.holds(there), false);
  goTo("/second");
  page.moved();
  assert.equal(page.holds(here), false);
  assert.equal(page.holds(there), true);
});

test("a record made at an old address of this page belongs here", () => {
  const { page } = browser("http://notes.lahe/a.html", {
    aliases: ["http://127.0.0.1:4000"],
    pathAliases: ["/old.html"],
    spellings: ["http://docs.lahe /b.html"]
  });
  assert.equal(page.holds(madeOn("http://127.0.0.1:4000", "/a.html")), true);
  assert.equal(page.holds(madeOn("http://127.0.0.1:4000", "/old.html")), true);
  assert.equal(page.holds(madeOn("http://docs.lahe", "/b.html")), true);
  assert.equal(page.holds(madeOn("http://127.0.0.1:4001", "/a.html")), false);
});

test("a page opened from disk has a name of its own", () => {
  const { page } = browser("file:///home/someone/notes/plan.html");
  assert.equal(page.now().path, "notes/plan.html");
});
