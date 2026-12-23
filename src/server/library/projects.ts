/*
 * read-when: Changing the project a row is labelled with, or how the Library shows a path.
 */

import fs from "node:fs";
import path from "node:path";
import { worktreeOf } from "./document-checks.ts";

export interface Project {
  readonly name: string;
  readonly root: string;
}

export interface Projects {
  of(file: string | null): Project | null;
  shown(file: string | null): string | null;
  hint(folder: string | null): string | null;
  forget(): void;
}

const CLAUDE_CONFIG_PROJECT = "claude config";

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function repoNameAt(folder: string): string | null {
  const marker = path.join(folder, ".git");
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(marker);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return path.basename(folder);
  if (!stat.isFile()) return null;
  try {
    const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(marker, "utf8"))?.[1];
    const owner = gitdir === undefined ? undefined : /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(gitdir)?.[1];
    if (owner !== undefined) return path.basename(owner);
  } catch {
    return path.basename(folder);
  }
  return path.basename(folder);
}

export function createProjects(home: string): Projects {
  let ofFile = new Map<string, Project | null>();
  let ofFolder = new Map<string, Project | null>();

  function above(folder: string): Project | null {
    const known = ofFolder.get(folder);
    if (known !== undefined) return known;
    const name = repoNameAt(folder);
    const parent = path.dirname(folder);
    const found = name !== null ? { name, root: folder } : parent === folder ? null : above(parent);
    ofFolder.set(folder, found);
    return found;
  }

  function lookUp(file: string): Project | null {
    const claudeHome = path.join(home, ".claude");
    if (file === claudeHome || file.startsWith(claudeHome + path.sep)) return { name: CLAUDE_CONFIG_PROJECT, root: claudeHome };
    const worktree = worktreeOf(file);
    if (worktree !== null) return { name: repoNameAt(worktree.repo) ?? path.basename(worktree.repo), root: worktree.root };
    let current = file;
    let stat = statOrNull(current);
    while (stat === null) {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
      stat = statOrNull(current);
    }
    return above(stat.isDirectory() ? current : path.dirname(current));
  }

  function of(file: string | null): Project | null {
    if (file === null || file === "") return null;
    const known = ofFile.get(file);
    if (known !== undefined) return known;
    const found = lookUp(file);
    ofFile.set(file, found);
    return found;
  }

  function hint(folder: string | null): string | null {
    if (folder === null || folder === "") return null;
    if (folder === home) return "~";
    return folder.startsWith(home + path.sep) ? "~" + folder.slice(home.length) : folder;
  }

  function shown(file: string | null): string | null {
    if (file === null || file === "") return null;
    const project = of(file);
    if (project !== null) {
      const relative = path.relative(project.root, file);
      if (relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.split(path.sep).join("/");
    }
    return hint(file);
  }

  return {
    of,
    shown,
    hint,
    forget() {
      ofFile = new Map();
      ofFolder = new Map();
    }
  };
}
