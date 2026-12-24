/*
 * read-when: Changing which page a handled answer is judged against, or when an answer is wrongly accepted or refused.
 */

import fs from "node:fs";
import path from "node:path";
import { FIELD } from "../../contract/record.ts";
import type { Item } from "../../contract/record.ts";
import { isLinkedPage } from "../../domain/review-pages.ts";
import { createRegistry } from "../rendering/markdown-links.ts";
import { artifactPath, isMarkdown } from "../rendering/markdown-source.ts";
import { render } from "../rendering/markdown.ts";
import { PandocPendingError } from "../rendering/pandoc-process.ts";
import { isWithin } from "../sites/home-boundary.ts";
import type { PairingReview } from "../sites/moved-page.ts";
import { fileForPage, linkedFileForPage, pairedPageFor } from "../sites/page-files.ts";
import { createRebuilder, waitsFor } from "../sites/rebuild.ts";
import type { Rebuilder, Refreshed } from "../sites/rebuild.ts";
import { targetsOf } from "../sites/recorded-files.ts";
import { renderForFile } from "../sites/site-render.ts";
import type { ServerLog } from "./server-log.ts";
import { readPage } from "./page-reading.ts";
import type { PageReading } from "./page-reading.ts";
import { checkable, verdictFor } from "./page-verdict.ts";
import type { PageShows } from "./replies.ts";
import { metaOnDisk } from "./review-files.ts";

export interface HandledCheck {
  readonly pageShows: PageShows;
}

export interface HandledCheckOptions {
  readonly dir: string;
  readonly log?: ServerLog | null | undefined;
  readonly rebuild?: Rebuilder | undefined;
}

export type CheckedReview = PairingReview & { readonly agent_session_id?: unknown };

interface Read {
  readonly html: string;
  readonly reading: PageReading;
}

const PAGES_KEPT = 64;

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function committedAt(item: Item): number {
  const at: unknown = item[FIELD.UPDATED_AT] || item[FIELD.CREATED_AT];
  return typeof at === "string" ? Date.parse(at) : NaN;
}

function filesInTarget(target: string, pagePath: unknown): string[] {
  const stat = statOrNull(target);
  if (stat?.isFile()) return [target];
  if (!stat?.isDirectory() || typeof pagePath !== "string" || pagePath === "") return [];
  let decoded: string;
  try {
    decoded = decodeURIComponent(pagePath);
  } catch {
    return [];
  }
  let relative = decoded.replace(/\\/g, "/").replace(/^\/+/, "");
  if (relative === "" || relative.endsWith("/")) relative += "index.html";
  const resolved = path.resolve(target, relative);
  return resolved !== path.resolve(target) && isWithin(resolved, path.resolve(target)) ? [resolved] : [];
}

export function pageFilesFor(review: CheckedReview, item: Item, dir: string): readonly string[] {
  const origin: unknown = item[FIELD.PAGE_ORIGIN];
  const pagePath: unknown = item[FIELD.PAGE_PATH];
  const siteFile = dir ? fileForPage(dir, origin, pagePath) : null;
  if (dir && !(siteFile !== null && fs.existsSync(siteFile))) {
    const paired = pairedPageFor(dir, review, origin, pagePath);
    if (paired !== null) return [paired];
  }
  if (siteFile !== null) return [siteFile];
  return targetsOf(review).flatMap((target) => filesInTarget(target, pagePath));
}

export function touchedSince(review: CheckedReview, item: Item, dir: string): boolean {
  const at = committedAt(item);
  if (!Number.isFinite(at)) return true;
  const more: readonly unknown[] = Array.isArray(review.source_paths) ? review.source_paths : [];
  const files = new Set(pageFilesFor(review, item, dir));
  for (const source of [review.source_path, ...more]) {
    if (typeof source === "string" && source !== "") files.add(source);
  }
  return [...files].some((file) => (statOrNull(file)?.mtimeMs ?? 0) > at);
}

export function createHandledCheck(options: HandledCheckOptions): HandledCheck {
  if (!options.dir) throw new Error("createHandledCheck: dir is required");
  const dir = options.dir;
  const log = options.log ?? null;
  const rebuild = options.rebuild ?? createRebuilder({ dir, log });
  const kept = new Map<string, Read>();

  function readingOf(file: string, html: string): PageReading {
    const held = kept.get(file);
    const read = held?.html === html ? held : { html, reading: readPage(html) };
    kept.delete(file);
    kept.set(file, read);
    const [oldest] = kept.keys();
    if (kept.size > PAGES_KEPT && oldest !== undefined) kept.delete(oldest);
    return read.reading;
  }

  function savedCopy(review: CheckedReview, source: string): string | null {
    const session = review.agent_session_id;
    if (typeof session !== "string" || session === "") return null;
    try {
      const copy = artifactPath(dir, session, source);
      if (fs.statSync(copy).mtimeMs < fs.statSync(source).mtimeMs) return null;
      return fs.readFileSync(copy, "utf8");
    } catch {
      return null;
    }
  }

  function htmlOf(review: CheckedReview, file: string): string | null {
    if (isMarkdown(file)) return renderForFile(dir, file) ?? savedCopy(review, file);
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  }

  function linkedShows(reviewId: string, item: Item): boolean | null {
    let file: string | null;
    try {
      file = linkedFileForPage(dir, reviewId, item[FIELD.PAGE_PATH]);
    } catch {
      return null;
    }
    const stat = file === null ? null : statOrNull(file);
    if (file === null || stat === null) return null;
    const at = committedAt(item);
    const nothingWritten = Number.isFinite(at) && stat.mtimeMs <= at;
    let html: string;
    try {
      html = isMarkdown(file)
        ? render(file, { links: createRegistry({}), background: true })
        : fs.readFileSync(file, "utf8");
    } catch (error) {
      if (error instanceof PandocPendingError) throw error;
      return null;
    }
    return verdictFor([readingOf(file, html)], item, nothingWritten);
  }

  function refresh(reviewId: string, review: CheckedReview): Refreshed | null {
    try {
      return rebuild.refresh(review);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      log?.serverLog("review " + reviewId + ": the page could not be refreshed before a handled check: " + why);
      return null;
    }
  }

  function judge(reviewId: string, item: Item): boolean | null {
    if (!checkable(item)) return null;
    const review = metaOnDisk(dir, reviewId);
    if (review === null) return null;
    const refreshed = refresh(reviewId, review);
    if (isLinkedPage(item[FIELD.PAGE_PATH])) return linkedShows(reviewId, item);
    const pages: PageReading[] = [];
    for (const file of pageFilesFor(review, item, dir)) {
      if (refreshed?.pending !== undefined && waitsFor(refreshed, file)) throw refreshed.pending;
      const html = htmlOf(review, file);
      if (html !== null) pages.push(readingOf(file, html));
    }
    if (pages.length === 0 && refreshed?.pending !== undefined) throw refreshed.pending;
    return verdictFor(pages, item, !touchedSince(review, item, dir));
  }

  return {
    pageShows(reviewId, item) {
      try {
        return judge(reviewId, item);
      } catch (error) {
        if (error instanceof PandocPendingError && error.stalled) return null;
        throw error;
      }
    }
  };
}

