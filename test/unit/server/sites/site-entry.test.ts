/*
 * read-when: Changing src/server/sites/site-entry.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  cleanLinked,
  cleanMountFiles,
  cleanMounts,
  parseEntry,
  rootProblem
} from "../../../../src/server/sites/site-entry.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function useHome(t: TestContext): string {
  const home = tempDir("lahe-entry-home-");
  const previous = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = home;
  t.after(() => {
    if (previous === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = previous;
  });
  return home;
}

test("the filesystem root, the state folder, and anything inside it are refused", () => {
  const home = tempDir("lahe-entry-home-");
  const state = tempDir("lahe-entry-state-");
  assert.equal(rootProblem(path.parse(home).root, "folder", state), "the filesystem root is never served");
  assert.equal(rootProblem(state, "folder", state), "the state folder is never served");
  fs.mkdirSync(path.join(state, "reviews", "x"), { recursive: true });
  assert.equal(rootProblem(path.join(state, "reviews", "x"), "folder", state), "the state folder is never served");
  const link = path.join(tempDir("lahe-entry-link-"), "state");
  fs.symlinkSync(state, link);
  assert.equal(rootProblem(state, "folder", link), "the state folder is never served");
});

test("a folder site must be a folder, and a notes site must be a file", () => {
  const home = tempDir("lahe-entry-home-");
  const state = tempDir("lahe-entry-state-");
  const file = path.join(home, "page.html");
  fs.writeFileSync(file, "<p>x</p>");
  assert.equal(rootProblem(file, "folder", state), "a folder site's root is not a folder: " + file);
  assert.equal(rootProblem(home, "page-only", state), "a notes site's root is not a file: " + home);
  assert.equal(rootProblem(home, "folder", state), null);
  assert.equal(rootProblem(file, "page-only", state), null);
  const missing = path.join(home, "missing");
  assert.equal(rootProblem(missing, "folder", state), "the root is not there: " + missing);
  assert.equal(rootProblem(home, "whole-disk", state), 'unknown site mode "whole-disk"');
  assert.equal(rootProblem("relative/path", "folder", state), "the root must be an absolute path");
  assert.equal(rootProblem(undefined, "folder", state), "the root must be an absolute path");
});

test("a root inside the state folder is refused when the state folder is named in another case", (t) => {
  const root = tempDir("lahe-entry-case-");
  const state = path.join(root, "State");
  fs.mkdirSync(path.join(state, "inside"), { recursive: true });
  if (!fs.existsSync(path.join(root, "STATE"))) {
    t.skip("this disk is case-sensitive");
    return;
  }
  const inside = fs.realpathSync.native(path.join(state, "inside"));
  assert.equal(rootProblem(inside, "folder", path.join(root, "state")), "the state folder is never served");
});

test("a mount is kept only under a Lahe prefix, with an absolute folder under home, hidden ones like any other", (t) => {
  const home = useHome(t);
  const outside = tempDir("lahe-entry-outside-");
  const hidden = path.join(home, ".config");
  fs.mkdirSync(hidden);
  const clean = cleanMounts({
    "/.lahe-source/aaaaaaaaaaaaaaaa/": outside,
    "/.lahe-source/bbbbbbbbbbbbbbbb/": hidden,
    "/.lahe-source/not-hex/": hidden,
    "/elsewhere/": hidden,
    "/.lahe-source/cccccccccccccccc/": "relative",
    "/.lahe-source/dddddddddddddddd/": 7
  });
  assert.deepEqual(clean, { "/.lahe-source/bbbbbbbbbbbbbbbb/": hidden });
  assert.deepEqual(cleanMounts(null), {});
  assert.deepEqual(cleanMounts("x"), {});
});

test("linked files and mount files keep absolute paths, once each, and safe review ids", () => {
  assert.deepEqual(cleanLinked({ "/a.md": ["r1", "r1", "../bad", 3], "rel.md": ["r1"], "/b.md": "r1", "/c.md": [] }), {
    "/a.md": ["r1"]
  });
  assert.deepEqual(cleanLinked(null), {});
  assert.deepEqual(cleanMountFiles(["/a", "/a", "rel", 7, null, "/b", { x: 1 }]), ["/a", "/b"]);
  assert.deepEqual(cleanMountFiles("/a"), []);
});

test("a record needs a text root and one of the two modes, and unknown fields are kept in place", () => {
  assert.equal(parseEntry(null), null);
  assert.equal(parseEntry({ mode: "folder" }), null);
  assert.equal(parseEntry({ root: "/a", mode: "other" }), null);
  assert.equal(parseEntry({ root: 7, mode: "folder" }), null);
  const written = {
    root: "/a",
    entry: "x.md",
    mode: "folder",
    later: { kept: true },
    mounts: { "/.lahe-source/aa/": "/b" },
    linked_files: { "/c.md": ["r1"] },
    mount_files: ["/d"]
  };
  const parsed = parseEntry(written);
  assert.equal(JSON.stringify(parsed), JSON.stringify(written));
  assert.deepEqual(parseEntry({ root: "/a", mode: "page-only" }), {
    root: "/a",
    mode: "page-only",
    entry: "",
    mounts: {},
    linked_files: {},
    mount_files: []
  });
});

test("a record's fields of the wrong type are read as empty, never passed on", () => {
  const parsed = parseEntry({
    root: "/a",
    mode: "folder",
    entry: 4,
    mounts: { "/p/": 9, "/q/": "/b" },
    linked_files: { "/c.md": "r1", "/d.md": ["r1", 2] },
    mount_files: ["/e", "/e", "rel"],
    main_checkout: 3,
    worktree_root: null,
    created_at: 12
  });
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), {
    root: "/a",
    mode: "folder",
    entry: "",
    mounts: { "/q/": "/b" },
    linked_files: { "/d.md": ["r1"] },
    mount_files: ["/e"],
    main_checkout: null,
    worktree_root: null
  });
});
