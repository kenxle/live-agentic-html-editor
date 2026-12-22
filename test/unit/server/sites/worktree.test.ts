/*
 * read-when: Changing src/server/sites/worktree.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { worktreeOf } from "../../../../src/server/sites/worktree.ts";

const NONE = { main_checkout: null, worktree_root: null, worktree_admin: null };

function tempHome(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-worktree-")));
}

function folder(base: string, relative: string): string {
  const full = path.join(base, relative);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

test("a root inside a sibling worktree names its main checkout from the .git file and git's back-link", () => {
  const home = tempHome();
  const main = folder(home, "ws/repo");
  const admin = folder(main, ".git/worktrees/feature");
  const worktree = folder(home, "ws/repo-worktrees/feature");
  fs.writeFileSync(path.join(worktree, ".git"), "gitdir: " + admin + "\n");
  fs.writeFileSync(path.join(admin, "gitdir"), path.join(worktree, ".git") + "\n");
  assert.deepEqual(worktreeOf(folder(worktree, "docs/ongoing")), {
    main_checkout: main,
    worktree_root: worktree,
    worktree_admin: admin
  });
});

test("a .git file whose main checkout does not link back names no main checkout", () => {
  const home = tempHome();
  const main = folder(home, "ws/victim");
  const admin = folder(main, ".git/worktrees/feature");
  const other = folder(home, "ws/somewhere-else");
  fs.writeFileSync(path.join(other, ".git"), "gitdir: nowhere\n");
  fs.writeFileSync(path.join(admin, "gitdir"), path.join(other, ".git") + "\n");
  const forged = folder(home, "ws/forged");
  fs.writeFileSync(path.join(forged, ".git"), "gitdir: " + admin + "\n");
  const noBackLink = folder(home, "ws/no-back-link");
  fs.writeFileSync(path.join(noBackLink, ".git"), "gitdir: " + path.join(home, "ws/nowhere/.git/worktrees/x") + "\n");
  assert.deepEqual(worktreeOf(folder(forged, "docs")), NONE);
  assert.deepEqual(worktreeOf(folder(noBackLink, "docs")), NONE);
});

test("an ordinary checkout, a .git file that points elsewhere and no checkout name nothing", () => {
  const home = tempHome();
  const repo = folder(home, "ws/plain");
  folder(repo, ".git");
  assert.deepEqual(worktreeOf(folder(repo, "docs")), NONE);
  const submodule = folder(home, "ws/sub");
  fs.writeFileSync(path.join(submodule, ".git"), "gitdir: ../plain/.git/modules/sub\n");
  assert.deepEqual(worktreeOf(submodule), NONE);
});
