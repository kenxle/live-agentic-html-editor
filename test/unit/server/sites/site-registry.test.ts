/*
 * read-when: Changing src/server/sites/site-registry.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { activate, activeFor, deactivate, entryOver, registryFor, siteNamed } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";

function stateFolder(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-registry-")));
  t.after(() => {
    deactivate(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("a held registry is found by the state folder's real path until it is deactivated", (t) => {
  const dir = stateFolder(t);
  const link = dir + "-link";
  fs.symlinkSync(dir, link);
  t.after(() => {
    fs.unlinkSync(link);
  });
  assert.equal(activeFor(dir), null);
  const sites = createSites({ dir });
  activate(dir, { sites, pagesPort: 1234 });
  assert.equal(activeFor(link)?.sites, sites);
  assert.equal(registryFor(link), activeFor(dir));
  assert.equal(activeFor(dir)?.stateDir, dir);
  assert.equal(activeFor(dir)?.laheNames(), false);
  assert.equal(activeFor(dir)?.printedPort(), null);
  assert.equal(activeFor(dir)?.items, null);
  deactivate(link);
  assert.equal(activeFor(dir), null);
});

test("with none held, registryFor reads sites.json and service.json and writes nothing", (t) => {
  const dir = stateFolder(t);
  const root = path.join(dir, "..", path.basename(dir) + "-root");
  fs.mkdirSync(root);
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  createSites({ dir }).bind({ root: fs.realpathSync.native(root), mode: "folder", entry: "a.md" });
  fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ pages: { port: 4567, lahe_names: { verified: true } } }));
  const before = fs.readdirSync(dir).map((name) => name + ":" + String(fs.statSync(path.join(dir, name)).mtimeMs));
  const read = registryFor(dir);
  assert.equal(read.pagesPort, 4567);
  assert.equal(read.laheNames(), true);
  assert.equal(read.sites.list().length, 1);
  assert.equal(activeFor(dir), null);
  assert.deepEqual(fs.readdirSync(dir).map((name) => name + ":" + String(fs.statSync(path.join(dir, name)).mtimeMs)), before);
  assert.equal(entryOver(dir, read.sites).stateDir, dir);
});

test("an origin names a site by the registry's port, and .lahe only while it is proved", (t) => {
  const dir = stateFolder(t);
  let proved = false;
  activate(dir, { sites: createSites({ dir }), pagesPort: 1483, laheNames: () => proved });
  const registry = registryFor(dir);
  assert.equal(siteNamed(registry, "http://notes.lahe.localhost:1483"), "notes");
  assert.equal(siteNamed(registry, "http://notes.lahe.localhost:1"), null);
  assert.equal(siteNamed(registry, "http://notes.lahe:1483"), null);
  proved = true;
  assert.equal(siteNamed(registry, "http://notes.lahe:1483"), "notes");
  assert.equal(siteNamed(registry, 7), null);
});
