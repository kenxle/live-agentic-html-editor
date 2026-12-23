/*
 * read-when: Changing src/server/sites/page-records.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { pageRecords, spellingsFor } from "../../../../src/server/sites/page-records.ts";
import { activate, deactivate } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";

interface World {
  readonly state: string;
  readonly folder: string;
  readonly name: string;
  readonly origin: string;
  readonly records: Map<string, Item[]>;
  readonly review: (id: string, meta: Record<string, unknown>) => void;
}

function world(t: TestContext): World {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-records-")));
  const state = path.join(home, "state");
  const folder = path.join(home, "docs");
  fs.mkdirSync(state);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "p.html"), "p");
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root: folder, mode: "folder", entry: "p.html" });
  const records = new Map<string, Item[]>();
  activate(state, { sites, pagesPort: 1483, items: (id) => records.get(id) ?? [] });
  t.after(() => {
    deactivate(state);
    fs.rmSync(home, { recursive: true, force: true });
  });
  return {
    state,
    folder,
    name,
    origin: "http://" + name + ".lahe.localhost:1483",
    records,
    review: (id, meta) => {
      const into = path.join(state, "reviews", id);
      fs.mkdirSync(into, { recursive: true });
      fs.writeFileSync(path.join(into, "meta.json"), JSON.stringify({ token: "t", ...meta }));
    }
  };
}

test("an address that is no site shows nothing", (t) => {
  const w = world(t);
  const review = { id: "r1", target_path: w.folder };
  assert.deepEqual(pageRecords(w.state, review, "http://127.0.0.1:1", "/p.html", []), { records: [], others: [] });
  assert.deepEqual(pageRecords(w.state, review, null, null, []), { records: [], others: [] });
});

test("this review's committed records, and other reviews' as titled groups with no review id or draft", (t) => {
  const w = world(t);
  const fixtures = createFixtures({ seed: "pr", page: { origin: w.origin, path: "/p.html" } });
  const mine = fixtures.comment();
  const draft = fixtures.draftComment();
  const theirs = fixtures.comment();
  w.review("r-mine", { target_path: w.folder });
  w.review("r-other", { target_path: w.folder, name: "Their plan" });
  w.review("r-retired", { target_path: w.folder, retired_at: "2026-01-01" });
  w.records.set("r-other", [theirs, fixtures.draftComment()]);
  w.records.set("r-retired", [fixtures.comment()]);
  const shown = pageRecords(w.state, { id: "r-mine", target_path: w.folder }, w.origin, "/p.html", [mine, draft]);
  assert.deepEqual(shown.records, [mine]);
  assert.deepEqual(shown.others, [{ key: "g1", title: "Their plan", agent: "an agent", records: [theirs] }]);
});

test("the other addresses a page's records were made at, without its own, at most sixteen", (t) => {
  const w = world(t);
  const file = path.join(w.folder, "p.html");
  const fixtures = createFixtures({ seed: "sp", page: { origin: w.origin, path: "/p.html" } });
  const here = fixtures.comment();
  const elsewhere = [...Array(20).keys()].map((i) => fixtures.comment({ page_origin: w.origin, page_path: "/p.html/../p" + String(i) }));
  const slashed = fixtures.comment({ page_path: "//p.html" });
  w.records.set("r1", [here, ...elsewhere, slashed]);
  assert.ok(isSafeId("r1"));
  const match = { review: "r1" as const, token: "t", notes: false, meta: { id: "r1", token: "t" } };
  const safe = isSafeId(match.review) ? match.review : null;
  assert.ok(safe !== null);
  const out = spellingsFor(w.state, w.name, "/p.html", file, { ...match, review: safe });
  assert.deepEqual(out, [w.origin + " //p.html"]);
  assert.deepEqual(spellingsFor(w.state, w.name, "/p.html", null, { ...match, review: safe }), []);
});
