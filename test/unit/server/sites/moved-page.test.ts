/*
 * read-when: Changing src/server/sites/moved-page.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { goneByPath, movedFileOf, pairOf, pairsInto } from "../../../../src/server/sites/moved-page.ts";
import { activate, deactivate, registryFor } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";

function world(t: TestContext): { readonly state: string; readonly root: string; readonly file: (name: string) => string } {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-moved-")));
  const state = path.join(dir, "state");
  const root = path.join(dir, "docs");
  fs.mkdirSync(state);
  fs.mkdirSync(root);
  const sites = createSites({ dir: state });
  sites.bind({ root, mode: "folder", entry: "a.md" });
  activate(state, { sites, pagesPort: 1483 });
  t.after(() => {
    deactivate(state);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = (name: string): string => {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, name);
    return full;
  };
  return { state, root, file };
}

test("a gone page pairs with the one later page of its name, and with none when there are two", async (t) => {
  const w = world(t);
  const gone = path.join(w.root, "a", "plan.md");
  const newer = w.file("b/plan.md");
  const review = { id: "r1", target_paths: [gone, newer] };
  const registry = registryFor(w.state);
  assert.equal(goneByPath(registry, gone), true);
  assert.equal(pairOf(registry, review, gone), newer);
  assert.equal(movedFileOf(w.state, review, gone), newer);
  assert.equal(pairsInto(registry, review, newer), true);
  await nextTurn();
  assert.equal(pairOf(registry, { id: "r1", target_paths: [gone, newer, w.file("c/plan.md")] }, gone), null);
  await nextTurn();
  assert.equal(pairOf(registry, { id: "r1", target_paths: [newer, gone] }, gone), null, "an earlier page is no pair");
  assert.equal(pairOf(registry, { id: "r1", target_paths: [newer] }, gone), null, "not one of the review's pages");
});

test("a gone page that is now a link out of its site pairs with the later file it leads to", (t) => {
  const w = world(t);
  const gone = path.join(w.root, "old.md");
  const newer = w.file("new.md");
  fs.symlinkSync(newer, gone);
  const review = { id: "r2", target_paths: [gone, newer] };
  const registry = registryFor(w.state);
  assert.equal(goneByPath(registry, gone), false, "still inside the site");
  assert.equal(movedFileOf(w.state, review, gone), null);
});

test("a new file that is no regular file, or is under no site's root, is no pair", (t) => {
  const w = world(t);
  const gone = path.join(w.root, "plan.md");
  const outside = path.join(w.root, "..", "plan.md");
  fs.writeFileSync(outside, "x");
  const folder = path.join(w.root, "sub", "plan.md");
  fs.mkdirSync(folder, { recursive: true });
  const registry = registryFor(w.state);
  assert.equal(pairOf(registry, { id: "r3", target_paths: [gone, path.resolve(outside)] }, gone), null);
  assert.equal(pairOf(registry, { id: "r4", target_paths: [gone, folder] }, gone), null);
});

test("a new file inside the state folder is no pair, though a site's root holds it", async (t) => {
  const w = world(t);
  const hidden = w.file("state-inside/plan.md");
  const gone = path.join(w.root, "plan.md");
  const registry = registryFor(w.state);
  const review = { id: "r5", target_paths: [gone, hidden] };
  assert.equal(pairOf(registry, review, gone), hidden, "the control: an ordinary folder");
  await nextTurn();
  const inside = { ...registry, stateDir: path.join(w.root, "state-inside") };
  assert.equal(pairOf(inside, review, gone), null);
});
