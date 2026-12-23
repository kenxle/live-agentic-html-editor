/*
 * read-when: Changing a field of a Library row, or what a row may show of a path.
 */

import path from "node:path";
import type { ListedPage, ListedRequest, ListedReview } from "../../contract/library-list.ts";
import type { LibraryRow, PlacedReview } from "./listed-parts.ts";
import type { Projects } from "./projects.ts";

const MOUNTED = "/.lahe-source/";

interface Served {
  readonly root: string;
  readonly mounts: unknown;
}

function servedFrom(placed: PlacedReview): Served | null {
  if (placed.site !== null && placed.site.root !== null) return { root: placed.site.root, mounts: placed.site.mounts };
  const record: unknown = placed.record;
  if (typeof record !== "object" || record === null) return null;
  const root = "root" in record ? record.root : null;
  return typeof root === "string" ? { root, mounts: "mounts" in record ? record.mounts : undefined } : null;
}

function decoded(pagePath: string): string {
  const bare = pagePath.split("?")[0] ?? "";
  try {
    return decodeURIComponent(bare);
  } catch {
    return bare;
  }
}

function insideHome(file: string, projects: Projects): string | null {
  const shown = projects.shown(file);
  return shown === null || shown.startsWith("/") ? null : shown;
}

function climbs(part: string): boolean {
  return part.split("/").includes("..");
}

export function pageSource(placed: PlacedReview, urlPath: string | null, projects: Projects): string | null {
  if (urlPath === null || urlPath === "") return null;
  const { servedPath, docPath } = placed.info;
  const clean = decoded(urlPath);
  const served = servedFrom(placed);
  const ownByRoot =
    clean === "/" &&
    served !== null &&
    ((servedPath !== null && path.dirname(servedPath) === served.root) || (docPath !== null && path.dirname(docPath) === served.root));
  if (servedPath !== null && (clean.split("/").pop() === path.basename(servedPath) || ownByRoot)) {
    return insideHome(docPath ?? servedPath, projects);
  }
  const mounts = served !== null && typeof served.mounts === "object" && served.mounts !== null ? served.mounts : {};
  for (const [prefix, folder] of Object.entries(mounts)) {
    if (!clean.startsWith(prefix) || typeof folder !== "string") continue;
    const rest = clean.slice(prefix.length);
    return climbs(rest) ? null : insideHome(path.join(folder, rest), projects);
  }
  if (clean.startsWith(MOUNTED)) return clean.split("/").slice(3).join("/") || null;
  if (served !== null && clean.startsWith("/") && !climbs(clean)) return insideHome(path.join(served.root, clean), projects);
  return null;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export function rowAnswer(row: LibraryRow, request: ListedRequest | null, projects: Projects): ListedReview {
  const lead = row.lead;
  const info = lead.info;
  let waiting = 0;
  let total = 0;
  let stalest: number | null = null;
  const pages: ListedPage[] = [];
  const seen = new Set<string | null>();
  for (const part of row.parts) {
    const { summary, countsAsOfMs, lastMs } = part.info;
    waiting += summary.waiting;
    total += summary.total;
    if (countsAsOfMs !== null && countsAsOfMs < lastMs && (stalest === null || countsAsOfMs < stalest)) stalest = countsAsOfMs;
    for (const page of summary.pages) {
      if (seen.has(page.path)) continue;
      seen.add(page.path);
      pages.push({ title: page.title, path: page.path, source: pageSource(part, page.path, projects) });
    }
  }
  const asOf = stalest ?? info.countsAsOfMs;
  const site = lead.site;
  const address = site === null || site.address === null || site.address === "" ? null : site.address;
  const moved = site?.moved === true;
  const shownFile = row.folder ?? (moved ? site.file : null) ?? info.docPath;
  return {
    id: info.id,
    title: row.title,
    display_name: row.displayName,
    file: row.file,
    folder: row.folderName,
    path_hint: row.pathHint,
    project_path: projects.shown(shownFile),
    fold_kind: row.parts.length > 1 ? (row.foldKind ?? "folder") : null,
    project: projects.of(shownFile)?.name ?? null,
    last: iso(info.lastMs),
    waiting,
    total,
    counts_as_of: asOf === null ? null : iso(asOf),
    ended: info.summary.ended,
    retired: info.retired,
    served_url: site?.worktree === true ? null : address,
    openable: lead.openable,
    kind: lead.kind,
    starred: row.starred,
    custom_name: row.customName || null,
    unreadable: row.parts.some((part) => part.unreadable),
    request,
    pages,
    folded_from: row.parts
      .slice(1)
      .map((part) => part.info.id)
      .sort(),
    address,
    moved
  };
}
