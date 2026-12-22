/*
 * read-when: Changing how the helper puts the script line back after a rebuild strips it, or when a rebuilt page comes back with no rail.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { route } from "../../contract/routes.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { scriptTag } from "../../contract/script-tag.ts";
import { placeScriptLine, reviewAlreadyInFile } from "./script-line.ts";

export const STABLE_MS = 500;

const STATIC_EXTENSIONS: readonly string[] = [".html", ".htm"];

export interface HelperLog {
  helperLog(line: string): void;
}

export interface HealerOptions {
  readonly log: HelperLog;
  readonly bundle: string;
  readonly now?: () => number;
}

export interface HealablePage {
  readonly path: string;
  readonly review: SafeId;
  readonly token: string;
  readonly helperOrigin: string;
  readonly servedBy: () => boolean;
}

export interface Healer {
  consider(page: HealablePage): string | null;
  lastHealAt(review: string): string | null;
}

type Watched =
  | { readonly phase: "seen"; readonly mtimeMs: number; readonly firstSeenAt: number }
  | { readonly phase: "settled"; readonly mtimeMs: number };

export function isStaticPage(file: string): boolean {
  return STATIC_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

function regularFile(file: string): fs.Stats | null {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

export function fileMtimeIso(file: string): string | null {
  return regularFile(file)?.mtime.toISOString() ?? null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function discard(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch {
    return;
  }
}

function replaceFile(target: string, contents: string): void {
  const name = "." + path.basename(target) + ".lahe-" + crypto.randomBytes(6).toString("hex");
  const temp = path.join(path.dirname(target), name);
  try {
    fs.writeFileSync(temp, contents);
    fs.renameSync(temp, target);
  } catch (error) {
    discard(temp);
    throw error;
  }
}

export function createHealer({ log, bundle, now = Date.now }: HealerOptions): Healer {
  const fallback = path.basename(bundle);
  const watched = new Map<string, Watched>();
  const healedAt = new Map<string, string>();

  function settle(file: string, mtimeMs: number): void {
    watched.set(file, { phase: "settled", mtimeMs });
  }

  function firstSighting(file: string, stat: fs.Stats): string {
    watched.set(file, { phase: "seen", mtimeMs: stat.mtimeMs, firstSeenAt: now() });
    return stat.mtime.toISOString();
  }

  function current(file: string): fs.Stats | null {
    const stat = regularFile(file);
    if (stat === null || (isStaticPage(file) && stat.size === 0)) {
      watched.delete(file);
      return null;
    }
    return stat;
  }

  function refreshFallback(page: HealablePage): void {
    try {
      fs.copyFileSync(bundle, path.join(path.dirname(page.path), fallback));
    } catch (error) {
      log.helperLog(
        "review " +
          page.review +
          ": the script line is back in " +
          page.path +
          " but the fallback copy beside it was not refreshed (" +
          messageOf(error) +
          ")"
      );
    }
  }

  function heal(page: HealablePage, html: string, seen: fs.Stats): string | null {
    const placed = placeScriptLine(
      html,
      scriptTag({
        src: page.helperOrigin + route("library.get").path,
        review: page.review,
        token: page.token,
        helper: page.helperOrigin,
        fallback
      })
    );
    const latest = current(page.path);
    if (latest === null) return null;
    if (latest.mtimeMs !== seen.mtimeMs || latest.size !== seen.size) return firstSighting(page.path, latest);

    try {
      replaceFile(page.path, placed.html);
    } catch (error) {
      log.helperLog(
        "review " + page.review + ": could not put the script line back into " + page.path + " (" + messageOf(error) + ")"
      );
      settle(page.path, seen.mtimeMs);
      return seen.mtime.toISOString();
    }
    refreshFallback(page);

    const after = regularFile(page.path) ?? seen;
    settle(page.path, after.mtimeMs);
    healedAt.set(page.review, new Date(now()).toISOString());
    log.helperLog(
      "review " +
        page.review +
        ": a rebuild stripped the script line out of " +
        page.path +
        ", so it was put back " +
        placed.where
    );
    return after.mtime.toISOString();
  }

  function consider(page: HealablePage): string | null {
    const stat = current(page.path);
    if (stat === null) return null;
    const iso = stat.mtime.toISOString();
    if (!isStaticPage(page.path)) return iso;

    const state = watched.get(page.path);
    if (state?.mtimeMs !== stat.mtimeMs) return firstSighting(page.path, stat);
    if (state.phase === "settled" || now() - state.firstSeenAt < STABLE_MS) return iso;

    if (page.servedBy()) {
      settle(page.path, stat.mtimeMs);
      return iso;
    }

    let html: string;
    try {
      html = fs.readFileSync(page.path, "utf8");
    } catch {
      return iso;
    }

    const carried = reviewAlreadyInFile(html);
    if (carried === null || carried === "") return heal(page, html, stat);
    if (carried !== page.review) {
      log.helperLog(
        "review " +
          page.review +
          ": not healing " +
          page.path +
          ", it carries review " +
          carried +
          " now, so it was re-attached somewhere else on purpose"
      );
    }
    settle(page.path, stat.mtimeMs);
    return iso;
  }

  return { consider, lastHealAt: (review) => healedAt.get(review) ?? null };
}
