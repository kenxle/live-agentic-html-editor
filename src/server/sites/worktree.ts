/*
 * read-when: Changing how a worktree's main checkout is found, or why a site records none.
 */

import fs from "node:fs";
import path from "node:path";
import type { WorktreeRecord } from "./site-entry.ts";

const NONE: WorktreeRecord = { main_checkout: null, worktree_root: null, worktree_admin: null };

function linksBack(adminDir: string, gitFile: string): boolean {
  try {
    const text = fs.readFileSync(path.join(adminDir, "gitdir"), "utf8").trim();
    if (text === "") return false;
    return fs.realpathSync.native(path.resolve(adminDir, text)) === fs.realpathSync.native(gitFile);
  } catch {
    return false;
  }
}

function fromGitFile(worktreeRoot: string, gitPath: string): WorktreeRecord {
  let text: string;
  try {
    text = fs.readFileSync(gitPath, "utf8");
  } catch {
    return NONE;
  }
  const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(text)?.[1];
  if (gitdir === undefined) return NONE;
  const adminDir = path.resolve(worktreeRoot, gitdir);
  const main = /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(adminDir)?.[1];
  if (main === undefined || !linksBack(adminDir, gitPath)) return NONE;
  try {
    return {
      main_checkout: fs.realpathSync.native(main),
      worktree_root: worktreeRoot,
      worktree_admin: adminDir
    };
  } catch {
    return NONE;
  }
}

export function worktreeOf(root: string): WorktreeRecord {
  let current = path.resolve(root);
  for (;;) {
    const gitPath = path.join(current, ".git");
    let stat: fs.Stats | null;
    try {
      stat = fs.statSync(gitPath);
    } catch {
      stat = null;
    }
    if (stat !== null) return stat.isFile() ? fromGitFile(current, gitPath) : NONE;
    const parent = path.dirname(current);
    if (parent === current) return NONE;
    current = parent;
  }
}
