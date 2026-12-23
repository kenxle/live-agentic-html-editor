/*
 * read-when: Changing src/server/sites/gone-worktree.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  moveOfSite,
  movedCopyOf,
  movedCopyOnSite,
  movedPlaceIn,
  recordedThroughMove,
  recordsACopyOn,
  underATwin
} from "../../../../src/server/sites/gone-worktree.ts";
import { activate, deactivate, registryFor } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";

interface World {
  readonly home: string;
  readonly state: string;
  readonly main: string;
  readonly worktree: string;
  readonly admin: string;
  readonly removeWorktree: () => void;
  readonly name: string;
}

function write(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

function world(t: TestContext, where: { readonly main?: (home: string) => string; readonly state?: (home: string) => string } = {}): World {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-gone-")));
  const before = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = path.join(home, "h");
  const state = where.state?.(home) ?? path.join(home, "state");
  const main = where.main?.(home) ?? path.join(home, "h", "repo");
  const worktree = path.join(home, "h", "wt");
  const admin = path.join(main, ".git", "worktrees", "wt");
  write(path.join(main, "docs", "a.md"), "main");
  write(path.join(worktree, "docs", "a.md"), "tree");
  write(path.join(worktree, ".git"), "gitdir: " + admin + "\n");
  write(path.join(admin, "gitdir"), path.join(worktree, ".git") + "\n");
  fs.mkdirSync(state, { recursive: true });
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root: path.join(worktree, "docs"), mode: "folder", entry: "a.md" });
  activate(state, { sites, pagesPort: 1483 });
  t.after(() => {
    deactivate(state);
    if (before === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  return {
    home,
    state,
    main,
    worktree,
    admin,
    name,
    removeWorktree: () => {
      fs.rmSync(worktree, { recursive: true, force: true });
    }
  };
}

function lost(w: World): string {
  return path.join(w.worktree, "docs", "a.md");
}

function copy(w: World): string {
  return path.join(w.main, "docs", "a.md");
}

test("a file of a removed worktree has a copy at the same path in the main checkout", async (t) => {
  const w = world(t);
  assert.equal(movedCopyOf(w.state, lost(w)), null, "not while it is there");
  w.removeWorktree();
  await nextTurn();
  assert.equal(movedCopyOf(w.state, lost(w)), copy(w));
  assert.deepEqual(movedPlaceIn(registryFor(w.state), lost(w)), { copy: copy(w), twin: path.join(w.main, "docs"), mode: "folder" });
  assert.equal(underATwin(registryFor(w.state), copy(w)), true);
  assert.equal(underATwin(registryFor(w.state), path.join(w.home, "h", "else.md")), false);
  assert.equal(movedCopyOf(w.state, path.join(w.home, "h", "other", "a.md")), null);
});

test("a worktree git still knows somewhere else is moved, not gone", async (t) => {
  const w = world(t);
  const elsewhere = write(path.join(w.home, "h", "moved", ".git"), "gitdir: x");
  fs.writeFileSync(path.join(w.admin, "gitdir"), elsewhere + "\n");
  w.removeWorktree();
  await nextTurn();
  assert.equal(movedCopyOf(w.state, lost(w)), null);
});

test("a main checkout that is not under home gives no copy", async (t) => {
  const w = world(t, { main: (home) => path.join(home, "outside", "repo") });
  w.removeWorktree();
  await nextTurn();
  assert.equal(movedCopyOf(w.state, lost(w)), null);
});

test("a main checkout inside the state folder gives no move", async (t) => {
  const w = world(t, { state: (home) => path.join(home, "h", "state"), main: (home) => path.join(home, "h", "state", "repo") });
  w.removeWorktree();
  await nextTurn();
  assert.equal(moveOfSite(w.state, w.name), null);
});

test("a copy that is a link out of the checkout is not a copy", async (t) => {
  const w = world(t);
  const secret = write(path.join(w.home, "h", "private.md"), "private");
  fs.rmSync(copy(w));
  fs.symlinkSync(secret, copy(w));
  w.removeWorktree();
  await nextTurn();
  assert.equal(movedCopyOf(w.state, lost(w)), null);
});

test("a recorded gone file is found through the move, and a site answers for it", async (t) => {
  const w = world(t);
  w.removeWorktree();
  await nextTurn();
  const registry = registryFor(w.state);
  const review = { target_path: lost(w) };
  assert.equal(recordedThroughMove(registry, review, copy(w)), true);
  assert.equal(recordedThroughMove(registry, review, path.join(w.main, "docs", "b.md")), false);
  const main = createSites({ dir: w.state, reader: true });
  main.load();
  const site = { root: path.join(w.main, "docs"), mode: "folder" as const, entry: "a.md", mounts: {}, linked_files: {}, mount_files: [] };
  assert.equal(recordsACopyOn(registry, site, review), true);
  assert.equal(recordsACopyOn(registry, { ...site, root: path.join(w.home, "h", "x") }, review), false);
  const gone = registry.sites.get(w.name);
  assert.ok(gone !== null);
  assert.equal(movedCopyOnSite(registry, gone, lost(w)), copy(w));
});

test("whether a worktree root is there is asked once per turn", (t) => {
  const w = world(t);
  const registry = registryFor(w.state);
  assert.equal(underATwin(registry, copy(w)), false);
  w.removeWorktree();
  assert.equal(underATwin(registry, copy(w)), false, "same turn");
});
