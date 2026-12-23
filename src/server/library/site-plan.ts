/*
 * read-when: Changing where the Library would serve a document from, or what may vouch for a folder.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { artifactPath, isMarkdown } from "../rendering/markdown-source.ts";
import type { MovedPlace } from "../sites/gone-worktree.ts";
import type { SiteMode } from "../sites/site-entry.ts";
import { indexOf } from "../sites/site-index.ts";
import type { Sites } from "../sites/sites.ts";
import { realOrNull } from "../store/real-paths.ts";

export const PAGE_EXTENSIONS: readonly string[] = [".html", ".htm", ".md", ".markdown"];

export interface OldServerRecord {
  readonly root?: unknown;
  readonly logical_root?: unknown;
  readonly mounts?: unknown;
}

export interface Document {
  readonly sourcePath: string | null;
  readonly servedPath: string | null;
  readonly notes: boolean;
  readonly sessionId: string;
  readonly records: readonly OldServerRecord[];
  readonly landing: (folder: string) => string | null;
}

export interface SitePlan {
  readonly mode: SiteMode;
  readonly root: string;
  readonly file: string;
  readonly contained: boolean;
}

export interface MovedPlan extends SitePlan {
  readonly moved: true;
  readonly twin: string;
}

export function within(file: string, root: string): boolean {
  return file === root || file.startsWith(root + path.sep);
}

export function isPageFile(file: string): boolean {
  return PAGE_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

export function urlPathUnder(root: string, file: string): string {
  return (
    "/" +
    path
      .relative(root, file)
      .split(path.sep)
      .filter((part) => part.length > 0)
      .map(encodeURIComponent)
      .join("/")
  );
}

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function folderPlan(file: string): SitePlan {
  return { mode: "folder", root: path.dirname(file), file, contained: true };
}

function candidate(document: Document): SitePlan | null {
  const source = document.sourcePath === null || document.sourcePath === "" ? null : realOrNull(document.sourcePath);
  if (source !== null && statOrNull(source)?.isFile() === true) {
    if (document.notes) return { mode: "page-only", root: source, file: source, contained: false };
    if (isMarkdown(source)) return folderPlan(source);
  }
  const served = document.servedPath === null || document.servedPath === "" ? null : realOrNull(document.servedPath);
  const stat = served === null ? null : statOrNull(served);
  if (served === null || stat === null) return null;
  if (stat.isDirectory()) {
    const landing = document.landing(served);
    const file = landing === null || landing === "" ? null : realOrNull(landing);
    return file !== null && within(file, served) ? { mode: "folder", root: served, file, contained: false } : null;
  }
  return stat.isFile() && isPageFile(served) ? folderPlan(served) : null;
}

function servedBy(record: OldServerRecord): unknown[] {
  return [record.root, record.logical_root, ...(isJsonObject(record.mounts) ? Object.values(record.mounts) : [])];
}

function vouched(dir: string, sites: Sites, plan: SitePlan, document: Document): boolean {
  if (plan.mode === "page-only") {
    if (sites.byRoot(plan.root, "page-only") !== null) return true;
  } else if (indexOf(sites).containing(plan.root).some((entry) => entry.site.mode === "folder")) {
    return true;
  }
  const { sourcePath, sessionId } = document;
  if (sourcePath !== null && sessionId !== "" && isMarkdown(sourcePath) && fs.existsSync(artifactPath(dir, sessionId, sourcePath))) {
    return true;
  }
  return (
    plan.mode === "folder" &&
    document.records.some((record) =>
      servedBy(record).some((folder) => {
        if (typeof folder !== "string" || folder === "") return false;
        const real = realOrNull(folder);
        return (real !== null && within(plan.root, real)) || within(plan.root, folder);
      })
    )
  );
}

export function planOf(dir: string, sites: Sites, document: Document): SitePlan | null {
  const plan = candidate(document);
  return plan !== null && vouched(dir, sites, plan, document) ? plan : null;
}

export function movedPlanAt(place: MovedPlace | null): MovedPlan | null {
  if (place === null || !isPageFile(place.copy)) return null;
  const { copy: file, twin } = place;
  if (place.mode === "page-only") return { mode: "page-only", root: file, file, contained: false, moved: true, twin };
  return within(path.dirname(file), twin) ? { ...folderPlan(file), moved: true, twin } : null;
}
