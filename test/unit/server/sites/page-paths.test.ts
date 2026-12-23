/*
 * read-when: Changing src/server/sites/page-paths.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { candidateOf, decodePath, locate, mountPrefixOf, urlDirOf } from "../../../../src/server/sites/page-paths.ts";
import type { Served } from "../../../../src/server/sites/page-paths.ts";

const PREFIX = "/.lahe-source/abc123/";

function home(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-paths-")));
  const before = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = dir;
  t.after(() => {
    if (before === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function folderSite(root: string, mounts: Record<string, string> = {}): Served {
  return { mode: "folder", root, mounts };
}

test("an encoded slash or backslash is refused in any case", () => {
  for (const raw of ["/a%2Fb", "/a%2fb", "/a%5cb", "/a%5Cb"]) assert.equal(decodePath(raw), null, raw);
});

test("a NUL or a backslash after decoding is refused", () => {
  assert.equal(decodePath("/a%00b"), null);
  assert.equal(decodePath("/a\\b"), null);
});

test("dot segments as sent, a bad escape, no leading slash and no text are refused", () => {
  for (const raw of ["/a/../b", "/./a", "/..", "/a%", "/%zz", "a", "", null, 7]) assert.equal(decodePath(raw), null, String(raw));
});

test("hidden names and escaped text pass", () => {
  assert.equal(decodePath("/.env"), "/.env");
  assert.equal(decodePath("/%2e%2e/a"), "/../a");
  assert.equal(decodePath("/caf%C3%A9.md"), "/café.md");
});

test("a mount answers only its literal prefix, on a folder site, while its folder is under home", (t) => {
  const inside = home(t);
  fs.mkdirSync(path.join(inside, "shared"));
  const mounted = folderSite("/site", { [PREFIX]: path.join(inside, "shared") });
  assert.deepEqual(locate(mounted, PREFIX + "a.md", PREFIX + "a.md"), {
    base: path.join(inside, "shared"),
    prefix: PREFIX,
    relative: "a.md",
    mounted: true,
    page: false
  });
  assert.equal(locate(mounted, PREFIX + "a.md", "/%2elahe-source/abc123/a.md"), null, "spelled another way");
  assert.equal(locate({ mode: "page-only", root: "/site/n.md", mounts: mounted.mounts }, PREFIX + "a.md", PREFIX + "a.md"), null);
  assert.equal(locate(folderSite("/site", { [PREFIX]: os.tmpdir() + "/elsewhere" }), PREFIX + "a.md", PREFIX + "a.md"), null);
  assert.equal(locate(folderSite("/site"), PREFIX + "a.md", PREFIX + "a.md"), null, "no such mount");
});

test("a notes page serves its own name and nothing else", () => {
  const notes: Served = { mode: "page-only", root: "/notes/today.md", mounts: {} };
  assert.deepEqual(locate(notes, "/today.md", "/today.md"), {
    base: "/notes",
    prefix: "/",
    relative: "today.md",
    mounted: false,
    page: true
  });
  assert.equal(locate(notes, "/other.md", "/other.md"), null);
});

test("a folder site reads under its root, dropping empty segments", () => {
  assert.equal(locate(folderSite("/site"), "//a//b.md", "//a//b.md")?.relative, "a/b.md");
});

test("a candidate never leaves its base, and a folder or trailing slash means its index", (t) => {
  const base = home(t);
  fs.mkdirSync(path.join(base, "sub"));
  const place = (relative: string): Parameters<typeof candidateOf>[0] => ({ base, prefix: "/", relative, mounted: false, page: false });
  assert.equal(candidateOf(place(""), "/"), path.join(base, "index.html"));
  assert.equal(candidateOf(place("sub"), "/sub"), path.join(base, "sub", "index.html"));
  assert.equal(candidateOf(place("no"), "/no/"), path.join(base, "no", "index.html"));
  assert.equal(candidateOf(place("../x"), "/x"), null);
});

test("a mount prefix is read off a path, and a folder under a mount has its URL", () => {
  assert.equal(mountPrefixOf(PREFIX + "a.md"), PREFIX);
  assert.equal(mountPrefixOf("/a.md"), null);
  assert.equal(urlDirOf("/", "/site", "/site/a b/c.md"), "/a%20b/");
  assert.equal(urlDirOf(PREFIX, "/site", "/site/c.md"), PREFIX);
});
