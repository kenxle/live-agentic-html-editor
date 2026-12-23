/*
 * read-when: Changing src/server/sites/file-review.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { committedRecords, holderOfFile, pickReview, reviewAnswersOnSite } from "../../../../src/server/sites/file-review.ts";
import type { PageAsked } from "../../../../src/server/sites/file-review.ts";
import type { SiteEntry } from "../../../../src/server/sites/site-entry.ts";
import { activate, deactivate, registryFor } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";

interface World {
  readonly state: string;
  readonly folder: string;
  readonly site: SiteEntry;
  readonly review: (id: string, meta: Record<string, unknown>) => void;
  readonly file: (name: string) => string;
}

function world(t: TestContext): World {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-pick-")));
  const state = path.join(home, "state");
  const folder = path.join(home, "docs");
  fs.mkdirSync(state);
  fs.mkdirSync(folder);
  t.after(() => {
    deactivate(state);
    fs.rmSync(home, { recursive: true, force: true });
  });
  const site: SiteEntry = { root: folder, mode: "folder", entry: "", mounts: {}, linked_files: {}, mount_files: [] };
  return {
    state,
    folder,
    site,
    review: (id, meta) => {
      const into = path.join(state, "reviews", id);
      fs.mkdirSync(into, { recursive: true });
      fs.writeFileSync(path.join(into, "meta.json"), JSON.stringify({ token: "tok-" + id, ...meta }));
    },
    file: (name) => {
      const full = path.join(folder, name);
      fs.writeFileSync(full, name);
      return full;
    }
  };
}

function asked(file: string, mounted = false): PageAsked {
  return { paths: [file], real: file, mounted };
}

function picked(w: World, file: string, site: SiteEntry = w.site, mounted = false): string | null {
  return pickReview(w.state, site, asked(file, mounted))?.review ?? null;
}

test("a review that recorded the file wins, the newest one, and a tie goes to the higher id", (t) => {
  const w = world(t);
  const file = w.file("a.html");
  w.review("r-old", { target_path: file, created_at: "2026-10-01T00:00:00.000Z" });
  w.review("r-served", { target_path: file, created_at: "2026-09-01T00:00:00.000Z", served_at: "2026-10-02T00:00:00.000Z" });
  w.review("r-folder", { target_path: w.folder, created_at: "2026-10-03T00:00:00.000Z" });
  assert.equal(picked(w, file), "r-served");
  w.review("r-zed", { target_path: file, created_at: "2026-10-02T00:00:00.000Z" });
  assert.equal(picked(w, file), "r-zed");
  const match = pickReview(w.state, w.site, asked(file));
  assert.equal(match?.token, "tok-r-zed");
  assert.equal(match.notes, false);
});

test("a retired review answers nowhere", (t) => {
  const w = world(t);
  const file = w.file("a.html");
  w.review("r1", { target_path: file, retired_at: "2026-10-01T00:00:00.000Z" });
  assert.equal(picked(w, file), null);
  assert.equal(holderOfFile(w.state, file), null);
  assert.equal(reviewAnswersOnSite(w.site, { id: "r1", target_path: file, retired_at: "x" }), false);
});

test("an --only review answers only on the pages it recorded", (t) => {
  const w = world(t);
  const a = w.file("a.html");
  const b = w.file("b.html");
  w.review("r-only", { target_path: a, only_recorded_pages: true });
  assert.equal(picked(w, a), "r-only");
  assert.equal(picked(w, b), null);
  assert.equal(picked(w, b, { ...w.site, linked_files: { [b]: ["r-only"] } }), null);
});

test("an --only review does not answer for the site's other pages or its link table", (t) => {
  const w = world(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-only-"));
  t.after(() => {
    fs.rmSync(outside, { recursive: true, force: true });
  });
  const page = path.join(fs.realpathSync.native(outside), "x.html");
  fs.writeFileSync(page, "x");
  const linking = { ...w.site, linked_files: { [page]: ["r-only"] } };
  const review = { id: "r-only", target_path: page, only_recorded_pages: true };
  assert.equal(reviewAnswersOnSite(linking, review), false);
  assert.equal(reviewAnswersOnSite(linking, { ...review, only_recorded_pages: false }), true);
  const elsewhere = { id: "r-only", target_path: w.folder, only_recorded_pages: true };
  assert.equal(reviewAnswersOnSite(w.site, elsewhere), true, "a folder it recorded is on the site");
});

test("a folder review answers for its folder, then a review that linked the file", (t) => {
  const w = world(t);
  const file = w.file("page.html");
  const linked = { ...w.site, linked_files: { [file]: ["r-link"] } };
  w.review("r-link", { target_path: path.join(w.folder, "..", "other", "o.html") });
  assert.equal(picked(w, file, linked), "r-link");
  w.review("r-folder", { target_path: w.folder });
  assert.equal(picked(w, file, linked), "r-folder");
  assert.equal(picked(w, file, linked, true), "r-link", "a mounted page gets only a linking review");
  assert.equal(picked(w, file, w.site, true), null);
});

test("a review lahe review opens: a recording one, else a folder or linking one that holds a comment", (t) => {
  const w = world(t);
  const file = w.file("page.html");
  const sites = createSites({ dir: w.state });
  const { name } = sites.bind({ root: w.folder, mode: "folder", entry: "page.html" });
  const origin = "http://" + name + ".lahe.localhost:1483";
  const item = (id: string, state: string): Record<string, unknown> => ({
    id: "itm_" + id,
    rev: 1,
    state,
    page_origin: origin,
    page_path: "/page.html"
  });
  const held = new Map<string, readonly Record<string, unknown>[]>();
  activate(w.state, { sites, pagesPort: 1483 });
  w.review("r-folder", { target_path: w.folder });
  assert.equal(holderOfFile(w.state, file), null, "a broad folder review with nothing said never claims it");
  const log = path.join(w.state, "reviews", "r-folder", "events.jsonl");
  held.set("r-folder", [item("one", "ready")]);
  const event = { event: "item.ready", event_id: "e1", seq: 1, item: "itm_one", rev: 1, record: held.get("r-folder")?.[0] };
  fs.writeFileSync(log, JSON.stringify(event) + "\n");
  assert.deepEqual(holderOfFile(w.state, file), { review: "r-folder", meta: holderOfFile(w.state, file)?.meta, tier: 2 });
  w.review("r-direct", { target_path: file });
  assert.equal(holderOfFile(w.state, file)?.review, "r-direct");
  assert.equal(holderOfFile(w.state, file)?.tier, 1);
});

test("committed records never include a draft, and come from the kept fold before the log", (t) => {
  const w = world(t);
  const sites = createSites({ dir: w.state });
  const fixtures = createFixtures({ seed: "cr" });
  const draft = fixtures.draftComment();
  const ready = fixtures.comment();
  activate(w.state, { sites, pagesPort: 1, items: () => [draft, ready] });
  assert.deepEqual(committedRecords(w.state, registryFor(w.state), "r1").map((one) => one.id), [ready.id]);
  activate(w.state, { sites, pagesPort: 1, items: () => null });
  assert.deepEqual(committedRecords(w.state, registryFor(w.state), "no-such"), []);
});
