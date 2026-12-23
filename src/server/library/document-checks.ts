/*
 * read-when: Changing which file a review's recorded path may lead to: a main copy, a script line's own page, or the page a folder opens on.
 */

import fs from "node:fs";
import path from "node:path";
import { EXISTING_TAG } from "../sites/script-line.ts";
import type { ReadText } from "../store/found-file.ts";
import { isPageFile } from "./site-plan.ts";

export interface WorktreePath {
  readonly repo: string;
  readonly root: string;
  readonly rest: string | null;
}

const WORKTREE = /^(.*)\/\.claude\/worktrees\/[^/]+(?:\/(.*))?$/;
const UNSAFE_PATH_CHARS = /['"`\\\u0000-\u001f\u007f-\u009f]/;
const SCRIPT_LINE_SCAN_MAX_BYTES = 8 * 1024 * 1024;
const FOLDER_PAGE_EXTENSIONS: readonly string[] = [".html", ".htm"];

export function worktreeOf(file: string): WorktreePath | null {
  const found = WORKTREE.exec(file);
  const repo = found?.[1];
  if (repo === undefined || repo === "") return null;
  const rest = found?.[2] ?? null;
  return { repo, rest, root: rest === null || rest === "" ? file : file.slice(0, file.length - rest.length - 1) };
}

function hasHiddenSegment(relative: string): boolean {
  return relative.split(/[\\/]/).some((segment) => segment.startsWith("."));
}

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function ownedByThisUser(stat: fs.Stats): boolean {
  return typeof process.getuid !== "function" || stat.uid === process.getuid();
}

export function mainCopyOf(file: string): string | null {
  if (statOrNull(file) !== null) return null;
  const place = worktreeOf(file);
  if (place === null || place.rest === null || place.rest === "") return null;
  if (hasHiddenSegment(place.rest)) return null;
  const named = path.join(place.repo, place.rest);
  if (UNSAFE_PATH_CHARS.test(named)) return null;
  let repo: string;
  let real: string;
  try {
    repo = fs.realpathSync(place.repo);
    real = fs.realpathSync(named);
  } catch {
    return null;
  }
  if (!real.startsWith(repo + path.sep)) return null;
  if (hasHiddenSegment(real.slice(repo.length))) return null;
  if (UNSAFE_PATH_CHARS.test(real)) return null;
  if (!isPageFile(real)) return null;
  const stat = statOrNull(real);
  return stat !== null && stat.isFile() && ownedByThisUser(stat) ? real : null;
}

export function ownScriptLineFile(
  file: string | null,
  reviewId: string,
  readFile: ReadText = (name, encoding) => fs.readFileSync(name, encoding)
): string | null {
  if (file === null || file === "") return null;
  const stat = statOrNull(file);
  if (stat === null || !stat.isFile() || stat.size > SCRIPT_LINE_SCAN_MAX_BYTES) return null;
  let text: string;
  try {
    text = readFile(file, "utf8");
  } catch {
    return null;
  }
  for (const found of text.matchAll(new RegExp(EXISTING_TAG.source, "gi"))) {
    if (found[1] === reviewId) return file;
  }
  return null;
}

function plainSegments(urlPath: string): string[] | null {
  const segments: string[] = [];
  for (const raw of urlPath.replace(/[?#].*$/s, "").split("/")) {
    if (raw === "") continue;
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (segment === "" || segment.startsWith(".") || /[/\\\u0000-\u001f\u007f]/.test(segment)) return null;
    segments.push(segment);
  }
  return segments.length === 0 ? null : segments;
}

export function pageFileIn(folder: string, urlPath: string | null): string | null {
  if (urlPath === null || !urlPath.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(urlPath)) return null;
  const segments = plainSegments(urlPath);
  if (segments === null) return null;
  const file = path.join(folder, ...segments);
  if (!FOLDER_PAGE_EXTENSIONS.includes(path.extname(file).toLowerCase())) return null;
  try {
    const real = fs.realpathSync(file);
    if (!real.startsWith(fs.realpathSync(folder) + path.sep)) return null;
    return fs.statSync(real).isFile() ? file : null;
  } catch {
    return null;
  }
}
