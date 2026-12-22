/*
 * read-when: Changing src/server/sites/site-index.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { NamedSite, SiteEntry } from "../../../../src/server/sites/site-entry.ts";
import { createSiteIndex, indexOf } from "../../../../src/server/sites/site-index.ts";

function site(root: string, more: Partial<SiteEntry> = {}): SiteEntry {
  return { root, mode: "folder", entry: "", mounts: {}, linked_files: {}, mount_files: [], ...more };
}

function names(found: readonly NamedSite[]): string[] {
  return found.map((one) => one.name);
}

const LIST: readonly NamedSite[] = [
  { name: "deep", site: site("/h/a/b") },
  { name: "top", site: site("/h/a", { mounts: { "/.lahe-source/aa/": "/h/m" } }) },
  { name: "notes", site: site("/h/a/b/n.md", { mode: "page-only", linked_files: { "/h/l.md": ["r1"] } }) },
  { name: "tree", site: site("/w/tree", { worktree_root: "/w/tree", main_checkout: "/h/repo" }) }
];

test("every answer is found from the folders above a path, in the registry's own order", () => {
  const index = createSiteIndex(LIST);
  assert.equal(index.size, 4);
  assert.deepEqual(names(index.containing("/h/a/b/n.md")), ["deep", "top", "notes"]);
  assert.deepEqual(names(index.containing("/h/ab")), []);
  assert.deepEqual(names(index.withRoot("/h/a")), ["top"]);
  assert.equal(index.mounting("/h/m/x.png")?.name, "top");
  assert.equal(index.mounting("/h/elsewhere"), null);
  assert.deepEqual(names(index.withPrefix("/.lahe-source/aa/")), ["top"]);
  assert.deepEqual(names(index.linking("/h/l.md")), ["notes"]);
  assert.deepEqual(names(index.worktreesOver("/h/repo/docs/a.md")), ["tree"]);
  assert.deepEqual(names(index.worktreesNear("/h")), ["tree"]);
  assert.deepEqual(names(index.worktreesNear("/h/repo/docs")), ["tree"]);
});

test("an answer is a new list each time", () => {
  const index = createSiteIndex(LIST);
  index.withRoot("/h/a").push({ name: "extra", at: 9, site: site("/h/a") });
  index.withPrefix("/.lahe-source/aa/").length = 0;
  assert.deepEqual(names(index.withRoot("/h/a")), ["top"]);
  assert.deepEqual(names(index.withPrefix("/.lahe-source/aa/")), ["top"]);
});

test("a stand-in registry with only a list is indexed from it", () => {
  const stand = { list: () => [{ name: "one", site: site("/h/one") }] };
  assert.equal(indexOf(stand).containing("/h/one/a.md")[0]?.name, "one");
});

test("a registry that keeps an index is asked for it", () => {
  const index = createSiteIndex([]);
  assert.equal(indexOf({ list: () => [], index: () => index }), index);
});
