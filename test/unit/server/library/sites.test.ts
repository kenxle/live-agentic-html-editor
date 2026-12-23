/*
 * read-when: Changing src/server/library/sites.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createCatalogSites, readOnly } from "../../../../src/server/library/sites.ts";
import type { StampedReviews } from "../../../../src/server/library/sites.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";

function world(t: TestContext): { readonly state: string; readonly docs: string } {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-libsites-")));
  const docs = path.join(top, "home", "docs");
  fs.mkdirSync(path.join(docs, "guide"), { recursive: true });
  fs.mkdirSync(path.join(top, "state"));
  t.after(() => {
    fs.rmSync(top, { recursive: true, force: true });
  });
  return { state: path.join(top, "state"), docs };
}

test("a file reviewed on its own is addressed under the folder site that holds it", (t) => {
  const w = world(t);
  const file = path.join(w.docs, "guide", "a b.html");
  fs.writeFileSync(file, "x");
  const sites = createSites({ dir: w.state });
  const outer = sites.bind({ root: w.docs, mode: "folder", entry: "index.html" });
  const lines: string[] = [];
  let port: number | null = null;
  const tools = createCatalogSites({ dir: w.state, sites, reviews: null, port: () => port, log: (line) => lines.push(line) });
  const plan = tools.planOf({ sourcePath: null, servedPath: file, notes: false, sessionId: "s1", records: [], landing: () => null });
  assert.ok(plan);
  const found = tools.siteFor(plan);
  assert.equal(found?.name, outer.name);
  assert.equal(tools.urlPathOf(plan, found), "/guide/a%20b.html");
  assert.equal(tools.urlPathOf(plan, null), "/a%20b.html");
  assert.equal(tools.addressOf(outer.name, "/x"), null, "no address before the pages port is bound");
  port = 1483;
  assert.equal(tools.addressOf(outer.name, "/x"), "http://" + outer.name + ".lahe.localhost:1483/x");
  const bound = tools.bindPlan(plan);
  assert.deepEqual([bound.name, bound.created, bound.urlPath], [outer.name, false, "/guide/a%20b.html"]);
  assert.equal(tools.pathUnder(bound, file), "/guide/a%20b.html");
  assert.equal(tools.pathUnder(bound, w.docs), null);
  assert.deepEqual(lines, []);
});

test("binding a plan nothing has a name for names one site, and asking never does", (t) => {
  const w = world(t);
  const sites = createSites({ dir: w.state });
  const lines: string[] = [];
  const tools = createCatalogSites({ dir: w.state, sites, reviews: null, port: () => 1483, log: (line) => lines.push(line) });
  const plan = { mode: "folder", root: w.docs, file: path.join(w.docs, "p.html"), contained: false } as const;
  assert.equal(tools.siteFor(plan), null);
  assert.equal(sites.list().length, 0);
  assert.equal(tools.bindPlan(plan).created, true);
  assert.equal(sites.list().length, 1);
  assert.equal(lines.length, 1);
});

test("stamp and recordMoved reach a review that is held, and only a moved plan is recorded", (t) => {
  const w = world(t);
  const said: unknown[] = [];
  const reviews: StampedReviews = {
    ensureKnown: (id) => said.push(["known", id]),
    get: (id) => (id === "r1" ? {} : null),
    stampServedByHelper: (id, at) => said.push(["stamp", id, at]),
    recordPaths: (id, paths) => said.push(["paths", id, paths])
  };
  const tools = createCatalogSites({ dir: w.state, sites: createSites({ dir: w.state }), reviews, port: () => null });
  tools.stamp("r1", 0);
  tools.stamp("r2", 0);
  const plan = { mode: "folder", root: w.docs, file: path.join(w.docs, "a.md"), contained: true } as const;
  tools.recordMoved("r1", plan);
  tools.recordMoved("r1", null);
  tools.recordMoved("r1", { ...plan, moved: true });
  tools.recordMoved("r1", { ...plan, file: path.join(w.docs, "p.html"), moved: true });
  assert.deepEqual(said.filter((one) => Array.isArray(one) && one[0] !== "known"), [
    ["stamp", "r1", "1970-01-01T00:00:00.000Z"],
    ["paths", "r1", { source_path: path.join(w.docs, "a.md") }],
    ["paths", "r1", { target_path: path.join(w.docs, "p.html") }]
  ]);
});

test("the read-only tools have no address and stamp nothing", (t) => {
  const w = world(t);
  const tools = readOnly(w.state);
  assert.equal(tools.addressOf("docs", "/a"), null);
  tools.stamp("r1", 0);
  assert.equal(tools.worktreeSiteFor("relative.html"), null);
  assert.equal(tools.movedPlanOf(7), null);
  assert.equal(tools.holderOf(path.join(w.docs, "nothing.html")), null);
});
