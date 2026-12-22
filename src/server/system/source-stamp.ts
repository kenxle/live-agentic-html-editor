/*
 * read-when: Changing how the helper notices it is older than the code, or when a stale helper is not restarted.
 */

import fs from "node:fs";
import path from "node:path";

export const REASON = "the helper was older than the code in this clone";

export type SourceVerdict =
  | { readonly stale: false; readonly helperStartedMs: null; readonly sourceMtimeMs: null }
  | { readonly stale: false; readonly helperStartedMs: number; readonly sourceMtimeMs: number | null }
  | { readonly stale: true; readonly helperStartedMs: number; readonly sourceMtimeMs: number };

export interface SourceOptions {
  readonly roots?: readonly string[];
}

export function reasonSentence(ending: string): string {
  return REASON.charAt(0).toUpperCase() + REASON.slice(1) + ending;
}

export function sourceRootsOf(clone: string): string[] {
  return [path.join(clone, "src"), path.join(clone, "vendor")];
}

export function roots(): string[] {
  const configured = process.env["LAHE_SOURCE_DIR"];
  if (configured !== undefined && path.isAbsolute(configured)) return [configured];
  return sourceRootsOf(path.join(import.meta.dirname, "..", "..", ".."));
}

function entriesOf(folder: string): fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

function mtimeOf(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function newestMtimeMs(folders: readonly string[], stopAboveMs: number): number | null {
  const stack = [...folders];
  let newest: number | null = null;
  for (let folder = stack.pop(); folder !== undefined; folder = stack.pop()) {
    for (const entry of entriesOf(folder)) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) stack.push(full);
      if (!entry.isFile()) continue;
      const mtime = mtimeOf(full);
      if (mtime === null) continue;
      if (newest === null || mtime > newest) newest = mtime;
      if (newest > stopAboveMs) return newest;
    }
  }
  return newest;
}

export function helperPredatesSource(startedAt: unknown, options: SourceOptions = {}): SourceVerdict {
  const started = typeof startedAt === "string" ? Date.parse(startedAt) : Number.NaN;
  if (!Number.isFinite(started)) return { stale: false, helperStartedMs: null, sourceMtimeMs: null };
  const newest = newestMtimeMs(options.roots ?? roots(), started);
  if (newest !== null && newest > started) return { stale: true, helperStartedMs: started, sourceMtimeMs: newest };
  return { stale: false, helperStartedMs: started, sourceMtimeMs: newest };
}
