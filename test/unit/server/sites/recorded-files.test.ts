/*
 * read-when: Changing src/server/sites/recorded-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  markdownSourcesOf,
  mayServeFrom,
  namesFile,
  placeOf,
  placesOf,
  recordedFiles,
  recordsFile,
  servedRootsOf,
  servesFrom,
  sourceOrderOf,
  targetsOf
} from "../../../../src/server/sites/recorded-files.ts";

function folder(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-recorded-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("targets are the list plus target_path when it lacks it, and only text is read", () => {
  assert.deepEqual(targetsOf({ target_paths: ["/a", 4, null, ""], target_path: "/b" }), ["/a", "/b"]);
  assert.deepEqual(targetsOf({ target_paths: ["/a"], target_path: "/a" }), ["/a"]);
  assert.deepEqual(targetsOf({ target_paths: "/a", target_path: 3 }), []);
});

test("sources are the Markdown files, once each, and the order keeps source_path first only when new", () => {
  const review = { source_path: "/b.md", source_paths: ["/a.md", "/b.md", "/c.html", 3] };
  assert.deepEqual(markdownSourcesOf(review), ["/b.md", "/a.md"]);
  assert.deepEqual(sourceOrderOf(review), ["/a.md", "/b.md"]);
  assert.deepEqual(sourceOrderOf({ source_path: "/z.md", source_paths: ["/a.md"] }), ["/z.md", "/a.md"]);
  assert.deepEqual(recordedFiles({ target_path: "/t.html", source_path: "/a.md" }), ["/t.html", "/a.md"]);
});

test("a frozen meta's places are worked out once", () => {
  const meta = Object.freeze({ target_path: "/a/b.html" });
  assert.equal(placesOf(meta), placesOf(meta));
  const live = { target_path: "/a/b.html" };
  assert.notEqual(placesOf(live), placesOf(live));
  assert.deepEqual(placesOf(meta).files, [{ text: "/a/b.html", file: "/a/b.html", base: "b.html", folder: "/a" }]);
});

test("a review records a file as written, or by name when it leads there on disk", (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, "real"));
  fs.writeFileSync(path.join(dir, "real", "a.md"), "a");
  fs.symlinkSync("real", path.join(dir, "link"));
  const real = path.join(dir, "real", "a.md");
  const review = { target_path: path.join(dir, "link", "a.md") };
  assert.equal(recordsFile(review, [], real), true);
  assert.equal(recordsFile(review, [review.target_path], null), true);
  assert.equal(recordsFile(review, [], null), false);
  assert.equal(recordsFile({ target_path: path.join(dir, "link", "b.md") }, [], real), false);
  assert.equal(namesFile(placeOf(review.target_path), real), true);
  assert.equal(namesFile(placeOf(path.join(dir, "gone.md")), path.join(dir, "gone.md")), true);
});

test("a review is served from its Markdown sources' folders, else from its targets", (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, "docs"));
  fs.mkdirSync(path.join(dir, "site"));
  fs.writeFileSync(path.join(dir, "docs", "a.md"), "a");
  fs.writeFileSync(path.join(dir, "site", "p.html"), "p");
  const source = { source_path: path.join(dir, "docs", "a.md"), target_path: path.join(dir, "site", "p.html") };
  assert.deepEqual(servedRootsOf(source), [path.join(dir, "docs")]);
  const page = { target_path: path.join(dir, "site", "p.html") };
  assert.deepEqual(servedRootsOf(page), [path.join(dir, "site")]);
  assert.deepEqual(servedRootsOf({ target_path: path.join(dir, "site") }), [path.join(dir, "site")]);
  assert.deepEqual(servedRootsOf({ target_path: path.join(dir, "gone", "x.html") }), []);
  assert.equal(servesFrom(page, path.join(dir, "site")), true);
  assert.equal(servesFrom(page, path.join(dir, "docs")), false);
  assert.equal(mayServeFrom(source, (folder) => folder === path.join(dir, "docs")), true);
});
