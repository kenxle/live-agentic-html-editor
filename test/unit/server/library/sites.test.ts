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
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { hold, release } from "../../../../src/server/store/review-files.ts";
import { createReviews } from "../../../../src/server/store/reviews.ts";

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
  assert.deepEqual(tools.holderOf(path.join(w.docs, "nothing.html"), "r1"), { known: true, review: null });
});

test("holderOf tells no holder from cannot tell", (t) => {
  const w = world(t);
  const file = path.join(w.docs, "p.html");
  const other = path.join(w.docs, "other.html");
  fs.writeFileSync(file, "x");
  fs.writeFileSync(other, "x");
  createReviews({ dir: w.state, log: createEventLog({ dir: w.state }) }).create({ id: "r_doc", target_path: file });
  hold(w.state);
  t.after(() => {
    release(w.state);
  });
  const tools = createCatalogSites({ dir: w.state, sites: createSites({ dir: w.state }), reviews: null, port: () => null });
  const meta = path.join(w.state, "reviews", "r_doc", "meta.json");
  const real = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (name: string, options: "utf8") => {
    if (name === meta) throw Object.assign(new Error("EACCES: never"), { code: "EACCES" });
    return real(name, options);
  });
  const found = tools.holderOf(file, "r_doc");
  assert.equal(found.known, false);
  t.mock.restoreAll();
  assert.deepEqual(tools.holderOf(file, "r_doc"), { known: true, review: "r_doc" });
  assert.deepEqual(tools.holderOf(other, "r_doc"), { known: true, review: null });
});

test("a lookup that throws is cannot tell, not no holder", (t) => {
  const w = world(t);
  const tools = createCatalogSites({ dir: w.state, sites: createSites({ dir: w.state }), reviews: null, port: () => null });
  fs.writeFileSync(path.join(w.state, "reviews"), "not a folder");
  assert.deepEqual(tools.holderOf(path.join(w.docs, "p.html"), "r_doc").known, true);
  t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE: full"), { code: "EMFILE" });
  });
  assert.equal(tools.holderOf(path.join(w.docs, "p.html"), "r_doc").known, false);
});

function twoOnOneFile(t: TestContext, failures: number) {
  const w = world(t);
  const file = path.join(w.docs, "p.html");
  fs.writeFileSync(file, "x");
  const reviews = createReviews({ dir: w.state, log: createEventLog({ dir: w.state }) });
  reviews.create({ id: "r_asked", target_path: file });
  reviews.create({ id: "r_theirs", target_path: file });
  hold(w.state);
  t.after(() => {
    release(w.state);
  });
  const theirs = path.join(w.state, "reviews", "r_theirs", "meta.json");
  const real = fs.readFileSync;
  let left = failures;
  t.mock.method(fs, "readFileSync", (name: string, options: "utf8") => {
    if (name === theirs && left > 0) {
      left -= 1;
      throw Object.assign(new Error("EMFILE: full"), { code: "EMFILE" });
    }
    return real(name, options);
  });
  const tools = createCatalogSites({ dir: w.state, sites: createSites({ dir: w.state }), reviews: null, port: () => null });
  return { tools, file };
}

test("while one review cannot be read, the asked review is not certain to hold the file, and another one found is", (t) => {
  const { tools, file } = twoOnOneFile(t, Infinity);
  assert.equal(tools.holderOf(file, "r_asked").known, false);
  assert.deepEqual(tools.holderOf(file, "r_other"), { known: true, review: "r_asked" });
});

test("a holder whose first read fails is found by the next one, never taken for nobody", (t) => {
  const { tools, file } = twoOnOneFile(t, 1);
  const first = tools.holderOf(file, "r_asked");
  assert.ok(!first.known || first.review === "r_theirs", JSON.stringify(first));
  assert.deepEqual(tools.holderOf(file, "r_asked"), { known: true, review: "r_theirs" });
});
