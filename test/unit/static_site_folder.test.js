// read-when: Changing how `lahe review <folder>` treats a folder of HTML pages as a static site rather than a dev server, or when its tests fail.

// A folder of HTML pages is a static site, not somebody's dev server.
//
// WHY THIS EXISTS. `lahe review <folder>` used to fall into the app-in-dev row
// every time, because a directory was classified as a dev server and nothing
// else. That row prints a script line for you to paste into the app's shared
// layout, and a set of wireframes has no shared layout: there is nowhere to
// paste it. The reviewer got a snippet instead of a URL, and the agent enrolled
// the pages one at a time to work around it.
//
// Two decisions live here, and both are cheap to get wrong:
//
//   1. WHICH DIRECTORIES ARE OURS. A directory holding at least one .html file
//      of its own is a static site we serve. A directory with no HTML in it is
//      still the dev-server row, because that is what pointing at a project
//      checkout means.
//   2. WHICH PAGE THE LINK OPENS. index.html when there is one, else the first
//      page in name order, so two runs on the same folder hand the reviewer the
//      same URL.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { folderEntryPage } = require("../../src/server/sites/folder-pages.ts");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(dir, name, body) {
  var file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body === undefined ? "<!doctype html><p>page</p>\n" : body);
  return file;
}

test("the open link is index.html when there is one, else the first page in name order", () => {
  const withIndex = tempDir("lahe-entry-index-");
  write(withIndex, "zebra.html");
  write(withIndex, "index.html");
  write(withIndex, "about.html");
  assert.equal(folderEntryPage(withIndex), "index.html");

  const withoutIndex = tempDir("lahe-entry-first-");
  write(withoutIndex, "zebra.html");
  write(withoutIndex, "about.html");
  write(withoutIndex, "notes.txt", "not a page\n");
  assert.equal(folderEntryPage(withoutIndex), "about.html");

  const oldSchool = tempDir("lahe-entry-htm-");
  write(oldSchool, "zebra.html");
  write(oldSchool, "index.htm");
  assert.equal(folderEntryPage(oldSchool), "index.htm");

  const empty = tempDir("lahe-entry-empty-");
  write(empty, "notes.txt", "not a page\n");
  assert.equal(folderEntryPage(empty), null);
});
