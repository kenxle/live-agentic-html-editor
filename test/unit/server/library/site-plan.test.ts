/*
 * read-when: Changing src/server/library/site-plan.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { isPageFile, movedPlanAt, planOf, urlPathUnder, within } from "../../../../src/server/library/site-plan.ts";
import type { Document } from "../../../../src/server/library/site-plan.ts";
import { artifactPath } from "../../../../src/server/rendering/markdown-source.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Sites } from "../../../../src/server/sites/sites.ts";

interface World {
  readonly state: string;
  readonly home: string;
  readonly docs: string;
  readonly sites: Sites;
  write(name: string, text?: string): string;
  plan(document: Partial<Document>): ReturnType<typeof planOf>;
}

function world(t: TestContext): World {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-plan-")));
  const state = path.join(top, "state");
  const home = path.join(top, "home");
  const docs = path.join(home, "docs");
  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(state);
  t.after(() => {
    fs.rmSync(top, { recursive: true, force: true });
  });
  const sites = createSites({ dir: state, home });
  return {
    state,
    home,
    docs,
    sites,
    write(name, text = "<p>x</p>") {
      const file = path.join(docs, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return file;
    },
    plan: (document) =>
      planOf(state, sites, {
        sourcePath: null,
        servedPath: null,
        notes: false,
        sessionId: "s1",
        records: [],
        landing: () => null,
        ...document
      })
  };
}

function vouchedFolder(w: World, root: string): void {
  w.sites.bind({ root, mode: "folder", entry: "index.html" });
}

test("L1: a notes page is that file by itself", (t) => {
  const w = world(t);
  const file = w.write("note.md", "# N\n");
  w.sites.bind({ root: file, mode: "page-only", entry: "note.md" });
  assert.deepEqual(w.plan({ sourcePath: file, notes: true }), { mode: "page-only", root: file, file, contained: false });
});

test("L1: a Markdown source is served from its folder, a page file from its folder", (t) => {
  const w = world(t);
  const md = w.write("a.md", "# A\n");
  const page = w.write("p.html");
  vouchedFolder(w, w.docs);
  assert.deepEqual(w.plan({ sourcePath: md }), { mode: "folder", root: w.docs, file: md, contained: true });
  assert.deepEqual(w.plan({ servedPath: page }), { mode: "folder", root: w.docs, file: page, contained: true });
  assert.deepEqual(w.plan({ sourcePath: page, servedPath: page }), { mode: "folder", root: w.docs, file: page, contained: true });
});

test("L1 and L2: a folder review is the folder, at the landing page inside it", (t) => {
  const w = world(t);
  const index = w.write("index.html");
  vouchedFolder(w, w.docs);
  assert.deepEqual(w.plan({ servedPath: w.docs, landing: () => index }), { mode: "folder", root: w.docs, file: index, contained: false });
  assert.equal(w.plan({ servedPath: w.docs, landing: () => null }), null);
  const outside = path.join(w.home, "outside.html");
  fs.writeFileSync(outside, "x");
  assert.equal(w.plan({ servedPath: w.docs, landing: () => outside }), null);
});

test("L1 and L2: a file that is no page has no plan, and nothing that is not there", (t) => {
  const w = world(t);
  const key = w.write("server.pem", "key");
  vouchedFolder(w, w.docs);
  assert.equal(w.plan({ servedPath: key }), null);
  assert.equal(w.plan({ sourcePath: key }), null);
  assert.equal(w.plan({ servedPath: path.join(w.docs, "gone.html") }), null);
  assert.equal(w.plan({}), null);
});

test("L3: with nothing vouching there is no plan", (t) => {
  const w = world(t);
  const md = w.write("a.md", "# A\n");
  assert.equal(w.plan({ sourcePath: md }), null);
  assert.equal(w.plan({ servedPath: w.write("p.html") }), null);
});

test("L3: a notes site vouches for its file only", (t) => {
  const w = world(t);
  const note = w.write("note.md", "# N\n");
  const other = w.write("other.md", "# O\n");
  w.sites.bind({ root: note, mode: "page-only", entry: "note.md" });
  assert.equal(w.plan({ sourcePath: other, notes: true }), null);
  assert.equal(w.plan({ sourcePath: other }), null);
});

test("L3: only a folder site vouches for a folder", (t) => {
  const w = world(t);
  const page = w.write("p.html");
  const note = w.write("note.md", "# N\n");
  w.sites.bind({ root: note, mode: "page-only", entry: "note.md" });
  assert.equal(w.plan({ servedPath: page }), null);
});

test("L3: a folder site that holds the root vouches", (t) => {
  const w = world(t);
  const page = w.write("deep/p.html");
  vouchedFolder(w, w.docs);
  assert.equal(w.plan({ servedPath: page })?.root, path.dirname(page));
});

test("L3: the CLI's own drawing of this Markdown for this session vouches", (t) => {
  const w = world(t);
  const md = w.write("a.md", "# A\n");
  const drawn = artifactPath(w.state, "s1", md);
  fs.mkdirSync(path.dirname(drawn), { recursive: true });
  fs.writeFileSync(drawn, "x");
  assert.equal(w.plan({ sourcePath: md })?.file, md);
  assert.equal(w.plan({ sourcePath: md, sessionId: "s2" }), null);
  assert.equal(w.plan({ sourcePath: md, sessionId: "" }), null);
});

test("L3: an old page server's record of the root, or a folder above it, vouches", (t) => {
  const w = world(t);
  const page = w.write("deep/p.html");
  for (const record of [{ root: w.docs }, { logical_root: w.docs }, { mounts: { "/.lahe-source/ab/": w.docs } }]) {
    assert.equal(w.plan({ servedPath: page, records: [record] })?.file, page, JSON.stringify(record));
  }
  assert.equal(w.plan({ servedPath: page, records: [{ root: path.join(w.home, "other") }, { root: 7 }, {}] }), null);
  const note = w.write("note.md", "# N\n");
  assert.equal(w.plan({ sourcePath: note, notes: true, records: [{ root: w.docs }] }), null, "a record never vouches for a notes page");
});

test("within and urlPathUnder keep to whole folder names", () => {
  assert.equal(within("/docs/a", "/docs"), true);
  assert.equal(within("/docs", "/docs"), true);
  assert.equal(within("/docs-old/a", "/docs"), false);
  assert.equal(urlPathUnder("/d", "/d/a b/c#.html"), "/a%20b/c%23.html");
  assert.equal(isPageFile("/a/B.HTML"), true);
  assert.equal(isPageFile("/a/b.pem"), false);
});

test("L6: a moved document is planned only as a page inside its twin", () => {
  const twin = path.join("/m", "docs");
  const copy = path.join(twin, "a.md");
  assert.deepEqual(movedPlanAt({ copy, twin, mode: "folder" }), { mode: "folder", root: twin, file: copy, contained: true, moved: true, twin });
  assert.deepEqual(movedPlanAt({ copy, twin: copy, mode: "page-only" }), {
    mode: "page-only",
    root: copy,
    file: copy,
    contained: false,
    moved: true,
    twin: copy
  });
  assert.equal(movedPlanAt({ copy: path.join("/m", "a.md"), twin, mode: "folder" }), null, "its folder is outside the twin");
  assert.equal(movedPlanAt({ copy: path.join(twin, "id_rsa.pem"), twin, mode: "folder" }), null, "no page");
  assert.equal(movedPlanAt(null), null);
});
