/*
 * read-when: Changing src/server/store/handled-check.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { KIND, STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { newItem } from "../../../../src/domain/item-revisions.ts";
import { createHandledCheck, pageFilesFor, touchedSince } from "../../../../src/server/store/handled-check.ts";
import { ensureReviewDir, metaPath } from "../../../../src/server/store/state-dir.ts";

const REVIEW = "handled-check-review";
const HOUR = 60 * 60 * 1000;

interface World {
  readonly dir: string;
  readonly page: string;
  readonly meta: { readonly id: string; readonly token: string; readonly target_path: string };
  write(body: string, at?: number): void;
}

function world(t: TestContext): World {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-handled-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, "state");
  const page = path.join(root, "guide.html");
  ensureReviewDir(dir, REVIEW);
  const meta = { id: REVIEW, token: "token", target_path: page };
  fs.writeFileSync(metaPath(dir, REVIEW), JSON.stringify(meta));
  const write = (body: string, at = Date.now() - HOUR): void => {
    fs.writeFileSync(page, "<!doctype html><title>t</title><body>" + body + "</body>");
    fs.utimesSync(page, new Date(at), new Date(at));
  };
  return { dir, page, meta, write };
}

function edit(number: number, overrides: Partial<Parameters<typeof newItem>[0]> = {}): Item {
  return newItem({
    id: "itm_" + String(number),
    kind: KIND.EDIT,
    state: STATE.READY,
    before: "Point " + String(number) + " is as it was.",
    after: "Point " + String(number) + " says what the reviewer typed.",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/guide.html",
    ...overrides
  });
}

function paragraphs(count: number): string {
  return Array.from(Array(count).keys(), (i) => "<p>Point " + String(i) + " is as it was.</p>").join("\n");
}

function countPageReadings(t: TestContext, atLeast: number): () => number {
  const normalize = t.mock.method(String.prototype, "normalize");
  return () => normalize.mock.calls.filter((call) => String(call.this).length > atLeast).length;
}

test("forty answers on one page read its words once, and a changed page once more", (t) => {
  const w = world(t);
  w.write(paragraphs(400));
  const check = createHandledCheck({ dir: w.dir });
  const items = Array.from(Array(40).keys(), (i) => edit(i));
  const readings = countPageReadings(t, 5000);
  assert.deepEqual(new Set(items.map((item) => check.pageShows(REVIEW, item))), new Set([false]));
  assert.equal(readings(), 1);
  w.write(paragraphs(401));
  for (const item of items) check.pageShows(REVIEW, item);
  assert.equal(readings(), 2);
});

test("a page that shows the words is true, and one that does not is false", (t) => {
  const w = world(t);
  w.write(paragraphs(2));
  const check = createHandledCheck({ dir: w.dir });
  assert.equal(check.pageShows(REVIEW, edit(0)), false);
  w.write("<p>Point 0 says what the reviewer typed.</p>");
  assert.equal(check.pageShows(REVIEW, edit(0)), true);
});

test("cannot tell is treated as told: an unknown review, an unreadable page, an item that is not checked", (t) => {
  const w = world(t);
  const check = createHandledCheck({ dir: w.dir });
  assert.equal(check.pageShows("review-that-does-not-exist", edit(0)), null);
  assert.equal(check.pageShows(REVIEW, edit(0)), null);
  w.write(paragraphs(1));
  assert.equal(check.pageShows(REVIEW, edit(0, { kind: KIND.COMMENT })), null);
});

test("touchedSince is the gate, and it fails toward leaving the item alone", (t) => {
  const w = world(t);
  w.write(paragraphs(1));
  const at = (ms: number): Item => edit(0, { updated_at: new Date(ms).toISOString(), created_at: new Date(ms).toISOString() });
  assert.equal(touchedSince(w.meta, at(Date.now() - 2 * HOUR), w.dir), true, "written since: not ours to grade");
  assert.equal(touchedSince(w.meta, at(Date.now()), w.dir), false, "nothing written since");
  assert.equal(touchedSince(w.meta, edit(0, { updated_at: "not a date", created_at: "not a date" }), w.dir), true);
});

test("a source written since counts, and a source that cannot be read is left out", (t) => {
  const w = world(t);
  w.write(paragraphs(1));
  const source = path.join(path.dirname(w.page), "guide.md");
  fs.writeFileSync(source, "words");
  const now = new Date().toISOString();
  const item = edit(0, { updated_at: now, created_at: now });
  assert.equal(touchedSince({ ...w.meta, source_path: source + ".gone" }, item, w.dir), false);
  fs.utimesSync(source, new Date(Date.now() + HOUR), new Date(Date.now() + HOUR));
  assert.equal(touchedSince({ ...w.meta, source_paths: [source] }, item, w.dir), true);
});

test("a folder target takes the item's own page, and never one outside it", (t) => {
  const w = world(t);
  const folder = path.dirname(w.page);
  const review = { id: REVIEW, target_paths: [folder] };
  assert.deepEqual(pageFilesFor(review, edit(0, { page_path: "/guide.html" }), ""), [w.page]);
  assert.deepEqual(pageFilesFor(review, edit(0, { page_path: "/sub/" }), ""), [path.join(folder, "sub", "index.html")]);
  assert.deepEqual(pageFilesFor(review, edit(0, { page_path: "/%2e%2e/outside.html" }), ""), []);
});
