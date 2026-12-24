/*
 * read-when: Changing src/cli/review/site-plan.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { planSite } from "../../../../src/cli/review/site-plan.ts";
import { folder } from "../server/rig.ts";

const PLAIN = { remove: false, origins: [] };

test("lahe review serves a page and a folder of pages itself, and leaves an app and a named origin to their owner", (t) => {
  const site = folder(t);
  const page = path.join(site, "index.html");
  fs.writeFileSync(page, "<p>x</p>");
  const project = folder(t);
  fs.writeFileSync(path.join(project, "package.json"), "{}");
  const shared = { mode: "folder", entry: "index.html", root: site, mounts: {}, linked: [], stamp: true };
  assert.deepEqual(planSite(site, site, null, PLAIN, false), { ...shared, served: "folder" });
  assert.deepEqual(planSite(page, page, null, PLAIN, false), { ...shared, served: "file" });
  assert.equal(planSite(project, project, null, PLAIN, false), null);
  assert.equal(planSite(site, site, null, { ...PLAIN, origins: ["http://localhost:3000"] }, false), null);
  assert.equal(planSite(site, site, null, { ...PLAIN, remove: true }, false), null);
  const gone = path.join(site, "gone.html");
  assert.equal(planSite(gone, gone, null, PLAIN, false), null);
});

test("a rendered page is served from its source's folder with the folders it links to, and a notes page alone", (t) => {
  const docs = folder(t);
  const source = path.join(docs, "a.md");
  const target = path.join(folder(t), "a-1.html");
  fs.writeFileSync(target, "<p>x</p>");
  const rendered = { target, assetPrefix: "/x/", assetRoot: docs, linkMounts: [{ prefix: "/m/", dir: "/far" }], linked: ["/far/b.md"], linkFilesPast: 0 };
  assert.deepEqual(planSite(target, source, rendered, PLAIN, false), {
    root: docs, mode: "folder", entry: "a.md", mounts: { "/m/": "/far" }, linked: ["/far/b.md"], served: "file", stamp: true
  });
  assert.deepEqual(planSite(target, source, rendered, PLAIN, true), {
    root: source, mode: "page-only", entry: "a.md", mounts: {}, linked: [], served: "page", stamp: true
  });
});
