/*
 * read-when: Changing how the helper re-renders a Markdown review after its source changes, or when the page does not reload.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { writeArtifact } from "../rendering/artifact.ts";
import type { WrittenArtifact } from "../rendering/artifact.ts";
import { artifactPath, isMarkdown } from "../rendering/markdown-source.ts";
import { PandocPendingError } from "../rendering/pandoc-process.ts";
import type { HelperLog } from "../store/helper-log.ts";
import { realOrNull } from "../store/real-paths.ts";
import { metaPath } from "../store/state-dir.ts";
import { isWithin } from "./home-boundary.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import { recordLinkedFor, warmSitePage } from "./site-render.ts";

export type RebuiltReview = RecordedPaths & {
  readonly id?: unknown;
  readonly agent_session_id?: unknown;
  readonly notes?: unknown;
};

export interface RenderPair {
  readonly source: string;
  readonly target: string;
  readonly session: string;
}

export type RefreshReason =
  | "not-a-rendered-markdown-review"
  | "source-missing"
  | "artifact-is-current"
  | "source-is-newer"
  | "render-failed"
  | "same-failure"
  | "render-pending";

export type Refreshed =
  | { readonly rendered: boolean; readonly reason: Exclude<RefreshReason, "render-pending">; readonly pending?: undefined }
  | {
      readonly rendered: false;
      readonly reason: "render-pending";
      readonly pending: PandocPendingError;
      readonly waitingFor: readonly string[];
    };

export interface Rebuilder {
  refresh(review: RebuiltReview): Refreshed;
}

interface Version {
  readonly mtimeMs: number;
  readonly size: number;
}

interface Failure extends Version {
  readonly at: number;
}

const RETRY_FAILED_MS = 60_000;
const WRITE_CODES: readonly string[] = ["ENOSPC", "EDQUOT", "EROFS", "EFBIG"];
const drawnHere = new Map<string, Version>();
const failedHere = new Map<string, Failure>();

export function readMeta(dir: string, reviewId: string): RebuiltReview | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(metaPath(dir, reviewId), "utf8"));
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function textsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && one !== "") : [];
}

function pairFor(dir: string, review: RebuiltReview, source: string, targets: readonly string[]): RenderPair | null {
  const session = review.agent_session_id;
  if (targets.length === 0 || !isMarkdown(source) || typeof session !== "string" || session === "") return null;
  let ours: string;
  try {
    ours = artifactPath(dir, session, source);
  } catch {
    return null;
  }
  const mine = targets.some((target) => path.resolve(target) === path.resolve(ours));
  return mine ? { source: path.resolve(source), target: path.resolve(ours), session } : null;
}

export function renderableOf(dir: string, review: RebuiltReview): RenderPair | null {
  const [source] = textsIn([review.source_path]);
  return source === undefined ? null : pairFor(dir, review, source, textsIn([review.target_path]));
}

export function renderablesOf(dir: string, review: RebuiltReview): readonly RenderPair[] {
  const targets = [...textsIn(review.target_paths), ...textsIn([review.target_path])];
  const pairs = new Map<string, RenderPair>();
  for (const source of [...textsIn([review.source_path]), ...textsIn(review.source_paths)]) {
    const pair = pairFor(dir, review, source, targets);
    if (pair !== null && !pairs.has(pair.source)) pairs.set(pair.source, pair);
  }
  return [...pairs.values()];
}

function realOr(file: string): string {
  return realOrNull(file) ?? path.resolve(file);
}

export function waitsFor(refreshed: Refreshed | null, file: string): boolean {
  return refreshed?.pending !== undefined && refreshed.waitingFor.includes(realOr(file));
}

function versionOf(file: string): Version | null {
  try {
    const stat = fs.statSync(file);
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
}

function same(one: Version, other: Version): boolean {
  return one.mtimeMs === other.mtimeMs && one.size === other.size;
}

function isCurrent(target: string, source: Version): boolean {
  const copy = versionOf(target);
  if (copy === null) return false;
  const drewFrom = drawnHere.get(target);
  return drewFrom === undefined ? copy.mtimeMs >= source.mtimeMs : same(drewFrom, source);
}

function couldNotWrite(error: unknown, target: string): boolean {
  if (!(error instanceof Error)) return false;
  const folder = path.dirname(target);
  const named = [
    "path" in error && typeof error.path === "string" ? error.path : null,
    "dest" in error && typeof error.dest === "string" ? error.dest : null
  ];
  if (named.some((one) => one !== null && isWithin(one, folder))) return true;
  return "code" in error && typeof error.code === "string" && WRITE_CODES.includes(error.code);
}

export function createRebuilder(options: { readonly dir: string; readonly log?: HelperLog | null | undefined }): Rebuilder {
  if (!options.dir) throw new Error("createRebuilder: dir is required");
  const dir = options.dir;
  const log = options.log ?? null;
  const told = new Set<string>();
  const causes = ["source-missing", "render-failed", "write-failed", "render-slow"];

  function note(message: string): void {
    log?.helperLog(message);
  }

  function noteOnce(id: string, cause: string, message: string): void {
    const key = id + "\u001f" + cause;
    if (told.has(key)) return;
    told.add(key);
    note(message);
  }

  function draw(review: RebuiltReview, pair: RenderPair, id: string): WrittenArtifact | Refreshed {
    const source = versionOf(pair.source);
    if (source === null) {
      noteOnce(
        id,
        "source-missing",
        "review " + id + ": the Markdown behind this page is not there right now, so its saved copy was not drawn again"
      );
      return { rendered: false, reason: "source-missing" };
    }
    if (isCurrent(pair.target, source)) return { rendered: false, reason: "artifact-is-current" };
    const failed = failedHere.get(pair.target);
    if (failed !== undefined && same(failed, source) && Date.now() - failed.at < RETRY_FAILED_MS) {
      return { rendered: false, reason: "same-failure" };
    }
    try {
      const written = writeArtifact(dir, pair.session, pair.source, { noFollow: review.notes === true, background: true });
      drawnHere.set(pair.target, source);
      failedHere.delete(pair.target);
      return written;
    } catch (error) {
      if (error instanceof PandocPendingError) {
        if (error.stalled) {
          noteOnce(id, "render-slow", "review " + id + ": " + error.message + ", so the page keeps the render it has: " + pair.source);
        }
        return {
          rendered: false,
          reason: "render-pending",
          pending: error,
          waitingFor: [realOr(pair.source), realOr(pair.target)]
        };
      }
      failedHere.set(pair.target, { ...source, at: Date.now() });
      const why = error instanceof Error ? error.message : String(error);
      if (couldNotWrite(error, pair.target)) {
        noteOnce(id, "write-failed", "review " + id + ": could not write the saved copy of " + pair.source + ": " + why);
      } else {
        noteOnce(
          id,
          "render-failed",
          "review " + id + ": could not re-render " + pair.source + ", so the page keeps the render it has: " + why
        );
      }
      return { rendered: false, reason: "render-failed" };
    }
  }

  function refreshPair(review: RebuiltReview, pair: RenderPair): Refreshed {
    const named = typeof review.id === "string" ? review.id : null;
    const id = String(named);
    const written = draw(review, pair, id);
    if ("reason" in written) return written;
    warmSitePage(dir, pair.source);
    if (named !== null) {
      recordLinkedFor(dir, pair.source, named, written.linked);
      for (const cause of causes) told.delete(id + "\u001f" + cause);
    }
    note("review " + id + ": re-rendered " + pair.source + " because it is newer than the page");
    return { rendered: true, reason: "source-is-newer" };
  }

  return {
    refresh(review) {
      const answers = renderablesOf(dir, review).map((pair) => refreshPair(review, pair));
      const waiting = answers.flatMap((one) => (one.pending === undefined ? [] : [one]));
      const [first] = waiting;
      if (first !== undefined) return { ...first, waitingFor: waiting.flatMap((one) => one.waitingFor) };
      return answers.find((one) => one.rendered) ?? answers[0] ?? { rendered: false, reason: "not-a-rendered-markdown-review" };
    }
  };
}
