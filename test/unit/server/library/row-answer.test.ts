/*
 * read-when: Changing src/server/library/row-answer.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlacedReview, PlacedSite, ReviewFacts } from "../../../../src/server/library/listed-parts.ts";
import { createProjects } from "../../../../src/server/library/projects.ts";
import { pageSource } from "../../../../src/server/library/row-answer.ts";

const HOME = "/home/p";
const projects = createProjects(HOME);

function site(root: string, mounts: Record<string, string> = {}): PlacedSite {
  return { mode: "folder", root, file: null, url_path: "/", name: "n", address: null, worktree: false, mounts };
}

function placed(info: Partial<ReviewFacts>, at: PlacedSite | null, record: PlacedReview["record"] = null): PlacedReview {
  return {
    info: {
      id: "r1",
      unreadable: false,
      sessionId: "s1",
      createdMs: null,
      lastMs: 0,
      countsAsOfMs: null,
      summary: { title: null, pages: [], waiting: 0, ready: 0, total: 0, ended: false },
      docPath: null,
      sourcePath: null,
      servedPath: null,
      notes: false,
      retired: false,
      origins: [],
      ...info
    },
    kind: "static",
    openable: "yes",
    origin: null,
    candidate: null,
    site: at,
    record,
    unreadable: false,
    foldable: false
  };
}

const source = (review: PlacedReview, urlPath: string | null) => pageSource(review, urlPath, projects);

test("the review's own page is its document, by its file's name or the root of its own folder", () => {
  const own = placed({ servedPath: HOME + "/d/a.html", docPath: HOME + "/d/a.md" }, site(HOME + "/d"));
  assert.equal(source(own, "/x/a.html?q"), "~/d/a.md");
  assert.equal(source(own, "/"), "~/d/a.md");
  assert.equal(source(own, null), null);
  assert.equal(source(own, ""), null);
});

test("a page behind a mount is shown where it really lives, and one under the root from there", () => {
  const review = placed({}, site(HOME + "/d", { "/.lahe-source/ab/": HOME + "/src" }));
  assert.equal(source(review, "/.lahe-source/ab/g/b%20c.md"), "~/src/g/b c.md");
  assert.equal(source(review, "/sub/p.html"), "~/d/sub/p.html");
  const old = placed({}, null, { root: HOME + "/old", mounts: { "/.lahe-source/cd/": HOME + "/m" } });
  assert.equal(source(old, "/.lahe-source/cd/x.md"), "~/m/x.md");
  assert.equal(source(old, "/x.html"), "~/old/x.html");
  assert.equal(source(placed({}, null), "/x.html"), null);
});

test("no absolute path outside home is shown", () => {
  assert.equal(source(placed({}, site("/var/www")), "/p.html"), null);
  assert.equal(source(placed({ servedPath: "/var/www/a.html" }, site("/var/www")), "/a.html"), null);
});

test("a page's source does not climb out of a mount", () => {
  const review = placed({}, site(HOME + "/d", { "/.lahe-source/ab/": HOME + "/src/x" }));
  assert.equal(source(review, "/.lahe-source/ab/%2E%2E/%2E%2E/secret.md"), null);
});

test("a page's source does not climb out of the root", () => {
  assert.equal(source(placed({}, site(HOME + "/d/x")), "/%2E%2E/secret.html"), null);
});

test("a mount the site no longer has is named from inside it, never by its own path", () => {
  assert.equal(source(placed({}, site(HOME + "/d")), "/.lahe-source/ab/g/b.md"), "g/b.md");
  assert.equal(source(placed({}, site(HOME + "/d")), "/.lahe-source/ab/"), null);
});
