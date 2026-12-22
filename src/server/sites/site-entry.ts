/*
 * read-when: Changing what one site's record may hold, which root may be a site, or which mounts and files a record keeps.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { mountableDir } from "./home-boundary.ts";

export const MODE: { readonly FOLDER: "folder"; readonly PAGE_ONLY: "page-only" } = {
  FOLDER: "folder",
  PAGE_ONLY: "page-only"
};
export type SiteMode = "folder" | "page-only";

const MOUNT_PREFIX = /^\/\.lahe-source\/[a-f0-9]+\/$/;

export interface WorktreeRecord {
  readonly main_checkout: string | null;
  readonly worktree_root: string | null;
  readonly worktree_admin: string | null;
}

export interface SiteEntry extends Partial<WorktreeRecord> {
  readonly root: string;
  readonly mode: SiteMode;
  entry: string;
  mounts: Readonly<Record<string, string>>;
  linked_files: Readonly<Record<string, readonly string[]>>;
  mount_files: readonly string[];
  readonly created_at?: string | undefined;
}

export interface NamedSite {
  readonly name: string;
  readonly site: SiteEntry;
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function textValues(table: unknown): Record<string, string> {
  if (!isJsonObject(table)) return {};
  return Object.fromEntries(
    Object.entries(table).flatMap(([key, value]) => (isText(value) ? [[key, value] as const] : []))
  );
}

function textLists(table: unknown): Record<string, string[]> {
  if (!isJsonObject(table)) return {};
  return Object.fromEntries(
    Object.entries(table).flatMap(([key, value]) =>
      Array.isArray(value) ? [[key, value.filter(isText)] as const] : []
    )
  );
}

function textOrNull(value: unknown): string | null {
  return isText(value) ? value : null;
}

export function cleanMounts(mounts: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(textValues(mounts)).filter(
      ([prefix, dir]) => MOUNT_PREFIX.test(prefix) && path.isAbsolute(dir) && mountableDir(dir)
    )
  );
}

export function cleanLinked(table: unknown): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(textLists(table)).flatMap(([file, ids]) => {
      const safe = [...new Set(ids.filter((id) => isSafeId(id)))];
      return path.isAbsolute(file) && safe.length > 0 ? [[file, safe] as const] : [];
    })
  );
}

export function cleanMountFiles(files: unknown): string[] {
  if (!Array.isArray(files)) return [];
  return [...new Set(files.filter(isText).filter((file) => path.isAbsolute(file)))];
}

export function parseEntry(value: unknown): SiteEntry | null {
  if (!isJsonObject(value)) return null;
  const root = value["root"];
  const mode = value["mode"];
  if (!isText(root) || (mode !== MODE.FOLDER && mode !== MODE.PAGE_ONLY)) return null;
  const entry = value["entry"];
  const createdAt = value["created_at"];
  return {
    ...value,
    root,
    mode,
    entry: isText(entry) ? entry : "",
    mounts: textValues(value["mounts"]),
    linked_files: textLists(value["linked_files"]),
    mount_files: cleanMountFiles(value["mount_files"]),
    ...("main_checkout" in value ? { main_checkout: textOrNull(value["main_checkout"]) } : {}),
    ...("worktree_root" in value ? { worktree_root: textOrNull(value["worktree_root"]) } : {}),
    ...("worktree_admin" in value ? { worktree_admin: textOrNull(value["worktree_admin"]) } : {}),
    ...("created_at" in value ? { created_at: isText(createdAt) ? createdAt : undefined } : {})
  };
}

export function rootProblem(root: unknown, mode: unknown, dir: string): string | null {
  if (!isText(root) || !path.isAbsolute(root)) return "the root must be an absolute path";
  if (path.parse(root).root === root) return "the filesystem root is never served";
  let state: string;
  try {
    state = fs.realpathSync.native(dir);
  } catch {
    state = path.resolve(dir);
  }
  if (root === state || root.startsWith(state + path.sep)) return "the state folder is never served";
  let stat: fs.Stats;
  try {
    stat = fs.statSync(root);
  } catch {
    return "the root is not there: " + root;
  }
  if (mode === MODE.FOLDER && !stat.isDirectory()) return "a folder site's root is not a folder: " + root;
  if (mode === MODE.PAGE_ONLY && !stat.isFile()) return "a notes site's root is not a file: " + root;
  if (mode !== MODE.FOLDER && mode !== MODE.PAGE_ONLY) return "unknown site mode " + JSON.stringify(mode);
  return null;
}
