/*
 * read-when: Changing src/server/sites/folder-pages.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { folderEntryPage, folderPages } from "../../../../src/server/sites/folder-pages.ts";

function folderWith(t: TestContext, names: readonly string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-pages-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const name of names) fs.writeFileSync(path.join(dir, name), "");
  return dir;
}

test("a folder's pages are its own .html and .htm files, any case, in byte order", (t) => {
  const dir = folderWith(t, ["c.HTML", "a.htm", "B.html", "notes.md", "html", "z.html.bak"]);
  fs.mkdirSync(path.join(dir, "sub.html"));
  fs.mkdirSync(path.join(dir, "deep"));
  fs.writeFileSync(path.join(dir, "deep", "inner.html"), "");
  assert.deepEqual(folderPages(dir), ["B.html", "a.htm", "c.HTML"]);
});

test("a folder opens at index.html, then index.htm, then its first page", (t) => {
  assert.equal(folderEntryPage(folderWith(t, ["a.html", "index.htm", "index.html"])), "index.html");
  assert.equal(folderEntryPage(folderWith(t, ["a.html", "index.htm"])), "index.htm");
  assert.equal(folderEntryPage(folderWith(t, ["b.html", "a.html"])), "a.html");
  assert.equal(folderEntryPage(folderWith(t, ["readme.md"])), null);
});

test("a folder that cannot be read has no pages", (t) => {
  const missing = path.join(folderWith(t, []), "missing");
  assert.deepEqual(folderPages(missing), []);
  assert.equal(folderEntryPage(missing), null);
});
