/*
 * read-when: Changing what makes an open page reload, or when a reload does not come.
 */

import fs from "node:fs";
import path from "node:path";
import { isLinkedPage } from "../../domain/review-pages.ts";
import type { ServerLog } from "../store/server-log.ts";
import { targetPathsOf } from "../store/review-record.ts";
import type { Review } from "../store/review-record.ts";
import { createHealer, fileMtimeIso } from "./heal.ts";
import { fileForPage, linkedFileForPage, servesFile } from "./page-files.ts";
import { isBehind as fileIsBehind, pageTime } from "./page-render.ts";
import { createRebuilder } from "./rebuild.ts";

const KEPT_MS = 500;

export interface PageTimes {
  timeFor(review: Review, origin: string | null, pagePath: string | null): string | null;
  isBehind(review: Review, origin: string | null, pagePath: string | null): boolean;
  lastHealAt(reviewId: string): string | null;
}

interface Kept {
  readonly key: string;
  readonly at: number;
  readonly byPath: ReadonlyMap<string, string | null>;
}

function decoded(pagePath: string): string | null {
  try {
    return decodeURIComponent(pagePath);
  } catch {
    return null;
  }
}

export function targetForPage(targets: readonly string[], pagePath: string | null): string | null {
  const [only] = targets;
  if (targets.length === 1) return only ?? null;
  if (typeof pagePath !== "string" || pagePath === "") return null;
  const page = (decoded(pagePath) ?? pagePath).replace(/\\/g, "/");
  const variants = page.endsWith("/") ? [page, page + "index.html", page + "index.htm"] : [page];
  const matches = targets.filter((target) => {
    const normalized = target.replace(/\\/g, "/");
    return variants.some(
      (variant) => variant !== "" && (normalized.endsWith(variant) || normalized === variant.replace(/^\//, ""))
    );
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export function pageUnderFolder(folder: string, pagePath: string | null): string | null {
  if (typeof pagePath !== "string" || pagePath === "") return null;
  try {
    if (!fs.statSync(folder).isDirectory()) return null;
  } catch {
    return null;
  }
  const spelled = decoded(pagePath);
  if (spelled === null) return null;
  let relative = spelled.replace(/\\/g, "/").replace(/^\/+/, "");
  if (relative === "" || relative.endsWith("/")) relative += "index.html";
  const resolved = path.resolve(folder, relative);
  return resolved.startsWith(folder + path.sep) ? resolved : null;
}

export function createPageTimes(options: {
  readonly dir: string;
  readonly log: ServerLog;
  readonly bundle: string;
  readonly now: () => number;
  readonly serverOrigin: () => string;
}): PageTimes {
  const { dir, log, now, serverOrigin } = options;
  const healer = createHealer({ log, bundle: options.bundle, now });
  const rebuilder = createRebuilder({ dir, log });
  const kept = new Map<string, Kept>();

  function redraw(review: Review): void {
    try {
      rebuilder.refresh(review);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      log.serverLog("review " + review.id + ": the re-render trigger threw and was ignored: " + why);
    }
  }

  function linkedFile(review: Review, pagePath: string | null): string | null {
    try {
      return linkedFileForPage(dir, review.id, pagePath);
    } catch {
      return null;
    }
  }

  function served(target: string): boolean {
    try {
      return servesFile(dir, target);
    } catch {
      return false;
    }
  }

  function look(review: Review, target: string, pagePath: string | null): string | null {
    const inFolder = pageUnderFolder(target, pagePath);
    if (inFolder !== null) return fileMtimeIso(inFolder);
    return healer.consider({
      path: target,
      review: review.id,
      token: review.token,
      serverOrigin: serverOrigin(),
      servedBy: () => served(target)
    });
  }

  function recordedTime(review: Review, pagePath: string | null): string | null {
    const targets = targetPathsOf(review);
    if (targets.length === 0) return null;
    const selected = targetForPage(targets, pagePath);
    const key = targets.join("\n") + "\n#page:" + (pagePath ?? "");
    const at = now();
    const cached = kept.get(review.id);
    if (cached?.key === key && at - cached.at < KEPT_MS) return selected === null ? null : (cached.byPath.get(selected) ?? null);
    redraw(review);
    const byPath = new Map(targets.map((target) => [target, look(review, target, pagePath)]));
    kept.set(review.id, { key, at, byPath });
    if (selected !== null) return byPath.get(selected) ?? null;
    return targets.length === 1 ? ([...byPath.values()][0] ?? null) : null;
  }

  return {
    timeFor(review, origin, pagePath) {
      const siteFile = fileForPage(dir, origin, pagePath);
      if (siteFile !== null && !isLinkedPage(pagePath)) {
        redraw(review);
        return pageTime(siteFile);
      }
      if (isLinkedPage(pagePath)) {
        const linked = linkedFile(review, pagePath);
        return linked === null ? null : pageTime(linked);
      }
      return recordedTime(review, pagePath);
    },
    isBehind(review, origin, pagePath) {
      const file = isLinkedPage(pagePath) ? linkedFile(review, pagePath) : fileForPage(dir, origin, pagePath);
      return file !== null && fileIsBehind(file);
    },
    lastHealAt: (reviewId) => healer.lastHealAt(reviewId)
  };
}
