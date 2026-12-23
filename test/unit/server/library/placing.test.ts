/*
 * read-when: Changing src/server/library/placing.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { ReviewFacts } from "../../../../src/server/library/listed-parts.ts";
import { placeReview } from "../../../../src/server/library/placing.ts";
import type { SitePlan } from "../../../../src/server/library/site-plan.ts";
import type { LibrarySites } from "../../../../src/server/library/sites.ts";

interface World {
  readonly top: string;
  write(relative: string, text?: string): string;
}

function world(t: TestContext): World {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-placing-")));
  t.after(() => {
    fs.rmSync(top, { recursive: true, force: true });
  });
  return {
    top,
    write(relative, text = "<p>x</p>") {
      const file = path.join(top, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return file;
    }
  };
}

function facts(fields: Partial<ReviewFacts>): ReviewFacts {
  return {
    id: "r1",
    unreadable: false,
    sessionId: "s1",
    createdMs: Date.parse("2026-10-01T00:00:00.000Z"),
    lastMs: 0,
    countsAsOfMs: 0,
    summary: { title: null, pages: [], waiting: 0, ready: 0, total: 0, ended: false },
    docPath: null,
    sourcePath: null,
    servedPath: null,
    notes: false,
    retired: false,
    origins: [],
    ...fields
  };
}

function served(file: string): Partial<ReviewFacts> {
  return { docPath: file, servedPath: file };
}

function sites(more: Partial<LibrarySites> = {}): LibrarySites {
  const never = (what: string) => (): never => assert.fail(what + " was called");
  return {
    answersFrom: never("answersFrom"),
    planOf: () => null,
    movedPlanOf: () => null,
    worktreeSiteFor: () => null,
    siteFor: () => null,
    urlPathOf: () => "/p.html",
    addressOf: (name, urlPath) => "http://" + name + urlPath,
    pathUnder: never("pathUnder"),
    holderOf: never("holderOf"),
    bindPlan: never("bindPlan"),
    stamp: never("stamp"),
    recordMoved: never("recordMoved"),
    ...more
  };
}

const NO_SERVERS = { records: [], bad: false };
const ON = { session: "ok", servers: NO_SERVERS } as const;
const folderPlan = (file: string): SitePlan => ({ mode: "folder", root: path.dirname(file), file, contained: true });

test("a legacy review is kind legacy, and has no site", (t) => {
  const file = world(t).write("a.html");
  const placed = placeReview(facts({ ...served(file), sessionId: "legacy" }), ON, sites({ planOf: () => folderPlan(file) }));
  assert.deepEqual([placed.kind, placed.openable, placed.site], ["legacy", "via-agent", null]);
});

test("a target that is no page file, with a port no old server had, is a dev server's", (t) => {
  const w = world(t);
  const folder = path.join(w.top, "app");
  fs.mkdirSync(folder);
  const origins = ["http://localhost:5000", "http://localhost:3000"];
  const record = { root: folder, port: 5000 };
  const on = { session: "ok", servers: { records: [], bad: false } } as const;
  const placed = placeReview(facts({ ...served(folder), origins }), on, sites());
  assert.deepEqual([placed.kind, placed.origin], ["dev-server", "http://localhost:5000"]);
  const covered = placeReview(facts({ ...served(folder), origins }), { session: "ok", servers: { records: [record], bad: false } }, sites());
  assert.deepEqual([covered.kind, covered.origin], ["static", null]);
  assert.equal(covered.record, record);
  const page = placeReview(facts({ ...served(w.write("a.html")), origins }), on, sites());
  assert.equal(page.kind, "static");
});

test("a static page with a plan opens, with the site's address once it has one", (t) => {
  const file = world(t).write("a.html");
  const plain = placeReview(facts(served(file)), ON, sites({ planOf: () => folderPlan(file) }));
  assert.equal(plain.openable, "yes");
  assert.deepEqual(plain.site, {
    mounts: {},
    mode: "folder",
    root: path.dirname(file),
    file,
    contained: true,
    url_path: "/p.html",
    name: null,
    address: null,
    worktree: false
  });
  const named = placeReview(
    facts(served(file)),
    ON,
    sites({
      planOf: () => folderPlan(file),
      siteFor: () => ({
        name: "docs",
        site: { root: path.dirname(file), mode: "folder", entry: "a.html", mounts: { "/.lahe-source/ab/": "/s" }, linked_files: {}, mount_files: [] }
      })
    })
  );
  assert.equal(named.site?.address, "http://docs/p.html");
  assert.deepEqual(named.site.mounts, { "/.lahe-source/ab/": "/s" });
});

test("a document that is there with no plan, and no document at all, go via the agent", (t) => {
  const file = world(t).write("a.html");
  assert.equal(placeReview(facts(served(file)), ON, sites()).openable, "via-agent");
  assert.equal(placeReview(facts({}), ON, sites()).openable, "via-agent");
  assert.equal(placeReview(facts({ unreadable: true }), ON, sites()).openable, "missing");
});

test("a moved document opens at its main copy, and says it moved", (t) => {
  const w = world(t);
  const copy = w.write("main/a.html");
  const gone = path.join(w.top, "gone", "a.html");
  const placed = placeReview(
    facts(served(gone)),
    ON,
    sites({ movedPlanOf: () => ({ ...folderPlan(copy), moved: true, twin: copy }) })
  );
  assert.deepEqual([placed.kind, placed.openable, placed.site?.moved, placed.site?.file], ["static", "yes", true, copy]);
});

test("a gone document that a worktree's site shows read-only is kind worktree", (t) => {
  const gone = path.join(world(t).top, "gone", "a.html");
  const placed = placeReview(facts(served(gone)), ON, sites({ worktreeSiteFor: () => ({ name: "wt", urlPath: "/a.html" }) }));
  assert.deepEqual([placed.kind, placed.openable, placed.site?.worktree, placed.site?.root, placed.site?.address], [
    "worktree",
    "yes",
    true,
    null,
    "http://wt/a.html"
  ]);
});

test("a gone document that nothing vouches for is missing", (t) => {
  const w = world(t);
  const gone = path.join(w.top, "gone", "a.html");
  assert.equal(placeReview(facts(served(gone)), ON, sites()).openable, "missing");
});

function removedWorktree(t: TestContext): { readonly doc: string; readonly copy: string; readonly root: string } {
  const w = world(t);
  const copy = w.write("repo/docs/a.html");
  const root = path.join(w.top, "repo", ".claude", "worktrees", "wt");
  return { copy, root, doc: path.join(root, "docs", "a.html") };
}

test("a worktree no site knew: only an old server's record with a root inside it starts the look", (t) => {
  const at = removedWorktree(t);
  const inside = { session: "ok", servers: { records: [{ root: at.root }], bad: false } } as const;
  const found = placeReview(facts(served(at.doc)), inside, sites());
  assert.deepEqual([found.kind, found.openable, found.candidate], ["worktree", "via-agent", at.copy]);
  const none = placeReview(facts(served(at.doc)), ON, sites());
  assert.deepEqual([none.openable, none.candidate], ["missing", null]);
  const above = { session: "ok", servers: { records: [{ root: path.dirname(path.dirname(at.root)) }], bad: false } } as const;
  assert.equal(placeReview(facts(served(at.doc)), above, sites()).candidate, null);
});

test("an old review of one page file folds by folder; a folder, a later one and a damaged one do not", (t) => {
  const w = world(t);
  const file = w.write("a.html");
  const old = { createdMs: Date.parse("2026-09-17T03:59:59.999Z"), ...served(file) };
  assert.equal(placeReview(facts(old), ON, sites()).foldable, true);
  assert.equal(placeReview(facts({ ...old, createdMs: Date.parse("2026-09-17T04:00:00.000Z") }), ON, sites()).foldable, false);
  assert.equal(placeReview(facts({ ...old, unreadable: true }), ON, sites()).foldable, false);
  assert.equal(placeReview(facts({ ...old, createdMs: null }), ON, sites()).foldable, false);
  assert.equal(placeReview(facts({ ...old, ...served(w.write("a.md")) }), ON, sites()).foldable, false);
  const folder = path.join(w.top, "x.html");
  fs.mkdirSync(folder);
  assert.equal(placeReview(facts({ ...old, ...served(folder) }), ON, sites()).foldable, false);
  assert.equal(placeReview(facts({ ...old, ...served(path.join(w.top, "gone.html")) }), ON, sites()).foldable, true);
});

test("a damaged session record marks the row", (t) => {
  const file = world(t).write("a.html");
  assert.equal(placeReview(facts(served(file)), { session: "bad", servers: NO_SERVERS }, sites()).unreadable, true);
  assert.equal(placeReview(facts(served(file)), { session: "missing", servers: NO_SERVERS }, sites()).unreadable, false);
});

test("the folder plan's landing page is the first page with comments that is in the folder, else its entry page", (t) => {
  const w = world(t);
  const folder = path.join(w.top, "site");
  const commented = w.write("site/b.html");
  const entry = w.write("site/index.html");
  const landings: (string | null)[] = [];
  const asked = sites({
    planOf: (document) => {
      landings.push(document.landing(folder));
      return null;
    }
  });
  const summary = { title: null, waiting: 0, ready: 0, total: 0, ended: false, pages: [{ path: "/nope.html", title: null, count: 1 }, { path: "/b.html", title: null, count: 1 }] };
  placeReview(facts({ ...served(folder), summary }), ON, asked);
  placeReview(facts(served(folder)), ON, asked);
  assert.deepEqual(landings, [commented, entry]);
});
