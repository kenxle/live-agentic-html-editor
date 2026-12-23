/*
 * read-when: Changing src/server/sites/site-names.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  candidates,
  freshName,
  isLabel,
  labelFor,
  nameFor,
  RESERVED
} from "../../../../src/server/sites/site-names.ts";

function tempHome(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-names-home-")));
}

function folder(base: string, relative: string): string {
  const full = path.join(base, relative);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

test("a folder and its two parents become lowercase labels in path order, joined by dots", () => {
  const home = tempHome();
  const root = folder(home, "Documents/workspace/live-agentic-html-editor/docs/ongoing");
  assert.equal(nameFor(root, { home }), "live-agentic-html-editor.docs.ongoing");
});

test("runs of other characters inside a folder name become one dash", () => {
  const home = tempHome();
  const root = folder(home, "repo/docs/features/20261011.02_stable_addresses");
  assert.equal(nameFor(root, { home }), "docs.features.20261011-02-stable-addresses");
  assert.equal(nameFor(folder(home, "A  B/__C__/My Notes!!"), { home }), "a-b.c.my-notes");
});

test("the home folder and anything above it are never part of a name, home reached through a link too", () => {
  const home = tempHome();
  const link = path.join(tempHome(), "home");
  fs.symlinkSync(home, link);
  assert.equal(nameFor(folder(home, "notes"), { home }), "notes");
  assert.equal(nameFor(folder(home, "a/b"), { home }), "a.b");
  assert.equal(nameFor(folder(home, "a/b"), { home: link }), "a.b");
});

test("a name with nothing left becomes doc", () => {
  const home = tempHome();
  assert.equal(nameFor(home, { home }), "doc");
  assert.equal(nameFor(folder(home, "___"), { home }), "doc");
});

test("each label is at most 63 characters", () => {
  const home = tempHome();
  const root = folder(home, "a/" + "x".repeat(80));
  assert.equal(nameFor(root, { home }), "a." + "x".repeat(63));
});

test("a name over 150 characters drops the outermost parent first", () => {
  const home = tempHome();
  const root = folder(home, ["a".repeat(60), "b".repeat(60), "c".repeat(60)].join("/"));
  assert.equal(nameFor(root, { home }), "b".repeat(60) + "." + "c".repeat(60));
});

test("xn-- and -- in positions 3 and 4 never reach a label", () => {
  assert.equal(labelFor("xn--abc"), "xn-abc");
  assert.equal(labelFor("ab--cd"), "ab-cd");
  assert.equal(isLabel("xn--abc"), false);
  assert.equal(isLabel("ab--cd"), false);
  assert.equal(isLabel("-ab"), false);
  assert.equal(isLabel("ab-"), false);
  assert.equal(isLabel("ab-cd"), true);
});

test("a notes page is named for the folder it sits in", () => {
  const home = tempHome();
  const file = path.join(folder(home, "x/y/notes"), "today.md");
  fs.writeFileSync(file, "# hi\n");
  assert.equal(nameFor(file, { home, mode: "page-only" }), "x.y.notes");
});

test("a second folder with the same name takes one more parent, then a number", () => {
  const home = tempHome();
  const taken = new Set<string>();
  const name = (relative: string): string => {
    const got = freshName(folder(home, relative), { home, mode: "folder" }, (one) => taken.has(one));
    taken.add(got);
    return got;
  };
  assert.equal(name("one/repo/docs/ongoing"), "repo.docs.ongoing");
  assert.equal(name("two/repo/docs/ongoing"), "two.repo.docs.ongoing");
  assert.equal(name("deep/two/repo/docs/ongoing"), "two.repo.docs.ongoing-2");
});

test("a numbered label is cut to fit 63 characters", () => {
  const home = tempHome();
  const root = folder(home, "y".repeat(70));
  const got = freshName(root, { home }, (one) => one === "y".repeat(63));
  assert.equal(got, "y".repeat(61) + "-2");
});

test("library, lahe, www and api are always taken", () => {
  const home = tempHome();
  assert.deepEqual([...RESERVED], ["library", "lahe", "www", "api"]);
  for (const word of RESERVED) {
    const got = freshName(folder(home, word), { home }, () => false);
    assert.equal(got, word + "-2");
  }
});

test("the candidates are the three-label name, then the four-label one when it differs", () => {
  const home = tempHome();
  assert.deepEqual(candidates(folder(home, "a/b/c/d"), { home }), ["b.c.d", "a.b.c.d"]);
  assert.deepEqual(candidates(folder(home, "a/b"), { home }), ["a.b"]);
});
