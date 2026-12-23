/*
 * read-when: A Markdown page shows an old version, stays plain or reloads at the wrong time, or changing how one is drawn and kept.
 */

import fs from "node:fs";
import { DRAWN_FROM_NAME } from "../../contract/markers.ts";
import { createRegistry } from "../rendering/markdown-links.ts";
import type { Mount } from "../rendering/markdown-links.ts";
import { readParts } from "../rendering/markdown-source.ts";
import type { SourceParts } from "../rendering/frontmatter.ts";
import { renderPage } from "../rendering/markdown.ts";
import { PandocPendingError } from "../rendering/pandoc-process.ts";
import { engineKey } from "../rendering/pandoc.ts";
import { realOrNull } from "../store/real-paths.ts";
import { addressesIn, filesNamed } from "./named-files.ts";
import { MOUNT_ROOT } from "./page-paths.ts";

export interface RenderOptions {
  readonly assetPrefix: string;
  readonly mounts: Readonly<Record<string, string>>;
  readonly siteRoot: string | null;
  readonly noFollow: boolean;
  readonly note: string | null;
}

export interface PageRender {
  readonly html: string;
  readonly note: string | null;
  readonly added: readonly Mount[];
  readonly linked: readonly string[];
  readonly past: number;
  readonly drawnFrom: string;
}

export interface PageFiles {
  readonly files: readonly string[];
  readonly over: number;
}

export type Drawing =
  | { readonly state: "drawn"; readonly render: PageRender }
  | { readonly state: "drawing"; readonly shown: PageRender | null; readonly ready: Promise<void>; readonly stalled: boolean };

interface Source {
  readonly mtimeMs: number;
  readonly size: number;
  readonly time: string;
}

interface Task {
  readonly file: string;
  readonly options: RenderOptions;
  readonly version: string;
  readonly source: Source;
  readonly parts: SourceParts;
}

interface Drawn {
  readonly version: string;
  readonly source: Source;
  readonly render: PageRender;
  readonly engine: "pandoc" | "marked";
  readonly askAgainAt: number | null;
}

interface Page {
  readonly file: string;
  options: RenderOptions;
  real: string | null;
  latest: Drawn | null;
  job: Promise<void> | null;
}

const PAGES_MAX = 64;
const pages = new Map<string, Page>();
const addresses = new WeakMap<PageRender, readonly string[]>();

function mountsOf(options: RenderOptions): Record<string, string> {
  return options.siteRoot === null ? { ...options.mounts } : { ...options.mounts, "/": options.siteRoot };
}

function keyOf(file: string, options: RenderOptions): string {
  const note = options.note ?? "\u0001readonly";
  return [file, options.assetPrefix, options.noFollow ? "1" : "0", note].join("\u0000");
}

function pageFor(file: string, options: RenderOptions): Page {
  const key = keyOf(file, options);
  const page = pages.get(key) ?? { file, options, real: null, latest: null, job: null };
  page.options = options;
  pages.delete(key);
  pages.set(key, page);
  if (pages.size <= PAGES_MAX) return page;
  for (const [oldKey, old] of pages) {
    if (old === page || old.job !== null) continue;
    pages.delete(oldKey);
    break;
  }
  return page;
}

function isDue(drawn: Drawn): boolean {
  return drawn.askAgainAt !== null && Date.now() >= drawn.askAgainAt;
}

function shownOf(page: Page): PageRender | null {
  const latest = page.latest;
  if (latest === null || (latest.engine !== "pandoc" && latest.askAgainAt === null)) return null;
  return latest.render;
}

function waiting(page: Page, error: unknown): Drawing {
  if (!(error instanceof PandocPendingError)) throw error;
  return { state: "drawing", shown: shownOf(page), ready: error.ready, stalled: error.stalled };
}

function make(task: Task): Drawn {
  const { options } = task;
  const registry = createRegistry({
    mounts: mountsOf(options),
    follow: !options.noFollow,
    inMount: options.assetPrefix.startsWith(MOUNT_ROOT)
  });
  const page = renderPage(task.file, {
    assetPrefix: options.assetPrefix,
    links: registry,
    noFollow: options.noFollow,
    background: true,
    parts: task.parts,
    ...(options.note === null ? { readOnlyNote: true } : { note: options.note })
  });
  return {
    version: task.version,
    source: task.source,
    engine: page.engine,
    askAgainAt: page.askAgainAt,
    render: {
      html: page.html,
      note: page.note,
      added: [...registry.added],
      linked: [...registry.linked],
      past: registry.past,
      drawnFrom: task.source.time
    }
  };
}

function keep(page: Page, drawn: Drawn): PageRender {
  const before = page.latest;
  let render = drawn.render;
  if (before?.source.time === drawn.source.time) {
    const better = before.askAgainAt !== null && drawn.askAgainAt === null;
    const shown = before.render.drawnFrom;
    render = { ...render, drawnFrom: better ? new Date(Date.parse(shown) + 1).toISOString() : shown };
  }
  page.latest = { ...drawn, render };
  page.real = realOrNull(page.file);
  return render;
}

async function finish(page: Page, task: Task, pandoc: Promise<void>): Promise<void> {
  let waitFor = pandoc;
  for (;;) {
    await waitFor;
    try {
      keep(page, make(task));
      break;
    } catch (error) {
      if (!(error instanceof PandocPendingError) || error.stalled) break;
      waitFor = error.ready;
    }
  }
  page.job = null;
}

export function drawPage(file: string, options: RenderOptions): Drawing {
  const stat = fs.statSync(file);
  const page = pageFor(file, options);
  let version: string;
  try {
    version = [stat.mtimeMs, stat.size, JSON.stringify(mountsOf(options)), engineKey({ background: file })].join("\u0000");
  } catch (error) {
    return waiting(page, error);
  }
  if (page.latest?.version === version && !isDue(page.latest)) return { state: "drawn", render: page.latest.render };
  if (page.job !== null) return { state: "drawing", shown: shownOf(page), ready: page.job, stalled: false };
  const source = { mtimeMs: stat.mtimeMs, size: stat.size, time: stat.mtime.toISOString() };
  const task = { file, options, version, source, parts: readParts(file, options.noFollow) };
  try {
    return { state: "drawn", render: keep(page, make(task)) };
  } catch (error) {
    if (!(error instanceof PandocPendingError) || error.stalled) return waiting(page, error);
    const ready = finish(page, task, error.ready);
    page.job = ready;
    return { state: "drawing", shown: shownOf(page), ready, stalled: false };
  }
}

export function filesOf(render: PageRender, options: RenderOptions): PageFiles {
  let named = addresses.get(render);
  if (named === undefined) {
    named = addressesIn(render.html, true);
    addresses.set(render, named);
  }
  const mounts = mountsOf(options);
  for (const added of render.added) mounts[added.prefix] = added.dir;
  const found = filesNamed(named, options.assetPrefix, mounts, { css: true });
  return { files: found.files, over: render.past + found.over };
}

function reviewedPage(file: string): Page | null {
  let best: Page | null = null;
  for (const page of pages.values()) {
    if ((page.file !== file && page.real !== file) || page.options.note !== "" || shownOf(page) === null) continue;
    if (best === null || (page.latest?.source.mtimeMs ?? 0) > (best.latest?.source.mtimeMs ?? 0)) best = page;
  }
  return best;
}

function lookAgain(file: string): { readonly time: string; readonly behind: boolean } | null {
  const page = reviewedPage(file);
  const latest = page?.latest;
  if (page === null || latest === undefined || latest === null) return null;
  try {
    const stat = fs.statSync(page.file);
    const current = stat.mtimeMs === latest.source.mtimeMs && stat.size === latest.source.size && !isDue(latest);
    const behind = !current && drawPage(page.file, page.options).state === "drawing";
    return { time: (page.latest ?? latest).render.drawnFrom, behind };
  } catch {
    return null;
  }
}

function fileTime(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat.mtime.toISOString() : null;
  } catch {
    return null;
  }
}

export function pageTime(file: string): string | null {
  const own = fileTime(file);
  return own === null ? null : (lookAgain(file)?.time ?? own);
}

export function isBehind(file: string): boolean {
  return lookAgain(file)?.behind ?? false;
}

export function datedPage(render: PageRender): string {
  return render.html.replace(
    "</head>",
    (end) => '<meta name="' + DRAWN_FROM_NAME + '" content="' + render.drawnFrom + '">' + end
  );
}
