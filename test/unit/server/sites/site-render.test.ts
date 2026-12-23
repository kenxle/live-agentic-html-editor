/*
 * read-when: Changing src/server/sites/site-render.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { reset, settled } from "../../../../src/server/rendering/pandoc.ts";
import { activate, deactivate } from "../../../../src/server/sites/site-registry.ts";
import { drawSitePage, renderForFile, warmSitePage } from "../../../../src/server/sites/site-render.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Sites } from "../../../../src/server/sites/sites.ts";
import { SKIP, standInPandoc } from "../rendering/support/stand-in-pandoc.ts";

interface World {
  readonly state: string;
  readonly sites: Sites;
  readonly name: string;
  readonly doc: string;
  readonly other: string;
}

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

function world(t: TestContext, engine: string | undefined): World {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-site-render-")));
  const before = { home: process.env["LAHE_HOME_DIR"], engine: process.env["LAHE_MARKDOWN_ENGINE"] };
  setEnv("LAHE_HOME_DIR", home);
  setEnv("LAHE_MARKDOWN_ENGINE", engine);
  const state = path.join(home, "state");
  const root = path.join(home, "docs");
  const far = path.join(home, "far");
  for (const folder of [state, root, far]) fs.mkdirSync(folder);
  const doc = path.join(root, "doc.md");
  fs.writeFileSync(path.join(far, "other.md"), "# Other\n");
  fs.writeFileSync(doc, "HOLD words and [other](../far/other.md)\n");
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root, mode: "folder", entry: "doc.md" });
  activate(state, { sites, pagesPort: 1483 });
  t.after(() => {
    deactivate(state);
    setEnv("LAHE_HOME_DIR", before.home);
    setEnv("LAHE_MARKDOWN_ENGINE", before.engine);
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { state, sites, name, doc, other: path.join(far, "other.md") };
}

function mountsOf(w: World): number {
  return Object.keys(w.sites.get(w.name)?.mounts ?? {}).length;
}

test("the check's render of a site's page adds nothing to the site, and warming it adds its mounts and files", (t) => {
  const w = world(t, "marked");
  assert.match(renderForFile(w.state, w.doc) ?? "", /words and/);
  assert.equal(mountsOf(w), 0);
  warmSitePage(w.state, w.doc);
  assert.equal(mountsOf(w), 1);
  assert.equal(w.sites.listed(w.name, w.other), true);
  assert.equal(renderForFile(w.state, path.join(w.state, "not.md")), null);
  assert.equal(renderForFile(w.state, w.state), null);
});

test("a finished drawing adds its mounts and files to the site, and says how many were past the limit", (t) => {
  const w = world(t, "marked");
  const site = w.sites.get(w.name);
  assert.ok(site !== null);
  const report = { registering: false, over: -1 };
  const found = drawSitePage(w.sites, { name: w.name, site }, w.doc, site.root, "/", "", report);
  assert.equal(found.state, "drawn");
  assert.deepEqual(report, { registering: true, over: 0 });
  assert.equal(mountsOf(w), 1);
});

test("a page still being drawn throws the pending error to the check, and warming it says nothing", { skip: SKIP }, (t) => {
  const w = world(t, undefined);
  const fake = standInPandoc();
  const before = process.env["LAHE_PANDOC"];
  t.after(async () => {
    fake.open();
    await settled(60000);
    reset();
    setEnv("LAHE_PANDOC", before);
  });
  setEnv("LAHE_PANDOC", fake.script);
  reset();
  assert.throws(() => renderForFile(w.state, w.doc), { pending: true });
  warmSitePage(w.state, w.doc);
  assert.equal(mountsOf(w), 0);
});
