/*
 * read-when: Changing src/server/library/own-page.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { CountedPage, ReviewCounts } from "../../../../src/server/library/listed-parts.ts";
import { createOwnPages } from "../../../../src/server/library/own-page.ts";

function counts(pages: readonly CountedPage[], title: string | null = null): ReviewCounts {
  return { title, pages, waiting: 1, ready: 2, total: 3, ended: false };
}

const page = (at: string, title: string | null, count = 1): CountedPage => ({ path: at, title, count });

function write(t: TestContext, name: string, text: string): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-own-"));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const file = path.join(folder, name);
  fs.writeFileSync(file, text);
  return file;
}

test("the page that is the review's own file leads and names it", () => {
  const got = createOwnPages().first(counts([page("/wire.html", "Wireframe", 9), page("/a%20b.md", "Mine")], "Wireframe"), "/x/a b.md", null);
  assert.deepEqual(got.pages.map((p) => p.title), ["Mine", "Wireframe"]);
  assert.equal(got.title, "Mine");
  assert.equal(got.total, 3);
});

test("with no page of its own, the page with most items leads", () => {
  const got = createOwnPages().first(counts([page("/a", "A", 1), page("/b", "B", 4), page("/c", "C", 4)], "A"), "/x/z.html", null);
  assert.deepEqual(got.pages.map((p) => p.title), ["B", "A", "C"]);
  assert.equal(got.title, "B");
});

test("a leading page with no title leaves the review's title", () => {
  const got = createOwnPages().first(counts([page("/a", null)], "Kept"), null, null);
  assert.equal(got.title, "Kept");
});

test("with no title at all it comes from the file: the page's <title>, else the Markdown's heading", (t) => {
  const own = createOwnPages();
  const built = write(t, "a.html", "<title>Built &amp; named</title>");
  const source = write(t, "a.md", "text\n# From the heading ##\n");
  assert.equal(own.first(counts([]), built, source).title, "Built & named");
  assert.equal(own.first(counts([]), write(t, "b.html", "<p>x</p>"), source).title, "From the heading");
  assert.equal(own.first(counts([]), source, null).title, "From the heading");
  assert.equal(own.first(counts([]), null, null).title, null);
});

test("only the first 64 KiB are read, and a title is cut at 200 characters", (t) => {
  const own = createOwnPages();
  assert.equal(own.first(counts([]), null, write(t, "a.md", "x".repeat(70000) + "\n# Late\n")).title, null);
  assert.equal(own.first(counts([]), write(t, "a.html", "<title>" + "t".repeat(300) + "</title>"), null).title?.length, 200);
});

test("a file's title is read again when the file changes, and a failed read is not kept", (t) => {
  const own = createOwnPages();
  const file = write(t, "a.html", "<title>One</title>");
  const refused = t.mock.method(fs, "openSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.equal(own.first(counts([]), file, null).title, null);
  refused.mock.restore();
  assert.equal(own.first(counts([]), file, null).title, "One");
  fs.writeFileSync(file, "<title>Two, longer</title>");
  assert.equal(own.first(counts([]), file, null).title, "Two, longer");
});
