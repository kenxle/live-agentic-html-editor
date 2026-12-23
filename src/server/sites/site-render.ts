/*
 * read-when: Changing what drawing a site's Markdown page adds to the site, or how rebuild and the handled check read a drawn page.
 */

import path from "node:path";
import { isMarkdown } from "../rendering/markdown-source.ts";
import { PandocPendingError } from "../rendering/pandoc-process.ts";
import { realOrNull } from "../store/real-paths.ts";
import { isWithin } from "./home-boundary.ts";
import { siteForFile } from "./page-files.ts";
import { drawPage, filesOf } from "./page-render.ts";
import type { Drawing, PageRender, RenderOptions } from "./page-render.ts";
import { urlDirOf } from "./page-paths.ts";
import type { NamedSite, SiteEntry } from "./site-entry.ts";
import { activeFor } from "./site-registry.ts";
import type { Sites } from "./sites.ts";

export interface SiteReport {
  registering: boolean;
  over: number;
}

interface Placed {
  readonly sites: Sites;
  readonly name: string;
  readonly file: string;
  readonly options: RenderOptions;
}

function optionsFor(site: SiteEntry, file: string, base: string, prefix: string, note: string | null): RenderOptions {
  return {
    assetPrefix: urlDirOf(prefix, base, file),
    mounts: site.mounts,
    siteRoot: site.mode === "folder" ? site.root : null,
    noFollow: site.mode === "page-only",
    note
  };
}

function register(sites: Sites, name: string, render: PageRender, options: RenderOptions): number {
  if (render.added.length > 0) {
    sites.addMounts(name, Object.fromEntries(render.added.map((mount) => [mount.prefix, mount.dir])));
  }
  const named = filesOf(render, options);
  if (named.files.length > 0) sites.addMountFiles(name, named.files);
  return named.over;
}

export function drawSitePage(
  sites: Sites,
  site: NamedSite,
  file: string,
  base: string,
  prefix: string,
  note: string | null,
  report?: SiteReport
): Drawing {
  const options = optionsFor(site.site, file, base, prefix, note);
  const drawing = drawPage(file, options);
  const finished = drawing.state === "drawn" ? drawing.render : drawing.shown;
  if (finished !== null) {
    if (report !== undefined) report.registering = true;
    const over = register(sites, site.name, finished, options);
    if (report !== undefined) report.over = over;
  }
  return drawing;
}

function placedOnSite(dir: string, file: string): Placed | null {
  const entry = activeFor(dir);
  const found = entry !== null && isMarkdown(file) ? siteForFile(entry.sites, file) : null;
  const real = found === null ? null : realOrNull(file);
  if (entry === null || found === null || real === null) return null;
  const { site, name } = found;
  const base = site.mode === "page-only" ? path.dirname(site.root) : site.root;
  if (!isWithin(real, base)) return null;
  return { sites: entry.sites, name, file: real, options: optionsFor(site, real, base, "/", "") };
}

export function renderForFile(dir: string, file: string): string | null {
  const placed = placedOnSite(dir, file);
  if (placed === null) return null;
  try {
    const drawing = drawPage(placed.file, placed.options);
    if (drawing.state === "drawn") return drawing.render.html;
    throw new PandocPendingError(drawing.ready, drawing.stalled);
  } catch (error) {
    if (error instanceof PandocPendingError) throw error;
    return null;
  }
}

export function warmSitePage(dir: string, file: string): void {
  const placed = placedOnSite(dir, file);
  if (placed === null) return;
  try {
    const drawing = drawPage(placed.file, placed.options);
    if (drawing.state === "drawn") register(placed.sites, placed.name, drawing.render, placed.options);
  } catch {
    return;
  }
}

export function recordLinkedFor(dir: string, file: string, reviewId: string, linked: readonly string[]): void {
  const entry = activeFor(dir);
  const found = entry !== null && linked.length > 0 ? siteForFile(entry.sites, file) : null;
  if (entry !== null && found !== null) entry.sites.addLinked(found.name, reviewId, linked);
}
