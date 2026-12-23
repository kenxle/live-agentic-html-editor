/*
 * read-when: Changing what the Library reads of one review, or when a review's title, counts or time are wrong.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { CATALOG } from "../../contract/library.ts";
import { STATE } from "../../contract/record.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { isUnansweredReady } from "../../domain/item-status.ts";
import { findOwnJson, isMissing } from "../store/found-file.ts";
import type { ReadText } from "../store/found-file.ts";
import { parseMeta } from "../store/review-files.ts";
import type { ReviewMeta } from "../store/review-files.ts";
import { createFold, foldEvents } from "../store/review-fold.ts";
import type { ReviewFold } from "../store/review-fold.ts";
import { projectFold } from "../store/review-projection.ts";
import { assertSafeReviewId, FILES, reviewDir, reviewsRoot } from "../store/state-dir.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { newestWorkIn } from "./last-worked.ts";
import type { CountedPage, ReviewCounts, ReviewFacts } from "./listed-parts.ts";
import type { OwnPages } from "./own-page.ts";

export const LOG_PIECE_BYTES: number = 256 * 1024;

export interface ReadReview {
  readonly facts: ReviewFacts;
  readonly certain: boolean;
  readonly metaRead: boolean;
}

export interface ReviewReader {
  keyOf(id: string): string;
  reading(id: string, meta: ReviewMeta | null): Generator<undefined, ReadReview>;
}

export interface ReviewReaderOptions {
  readonly dir: string;
  readonly ownPages: OwnPages;
  readonly readFile?: ReadText | undefined;
}

type Looked =
  | { readonly state: "there"; readonly stat: fs.Stats }
  | { readonly state: "none" }
  | { readonly state: "damaged" }
  | { readonly state: "unreadable" };

interface Projected {
  readonly counts: ReviewCounts;
  readonly generatedMs: number | null;
  readonly sessionId: string | null;
}

interface Json {
  readonly value: Projected;
  readonly mtimeMs: number;
}

interface Kept<T> {
  readonly key: string;
  readonly value: T;
}

const LEGACY = "legacy";
const NEWLINE = 0x0a;
const WEB_ORIGIN = /^https?:\/\//;
const NO_COUNTS: ReviewCounts = { title: null, pages: [], waiting: 0, ready: 0, total: 0, ended: false };

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function msOf(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function lookAt(file: string): Looked {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    return { state: isMissing(error) ? "none" : "unreadable" };
  }
  return stat.isSymbolicLink() ? { state: "damaged" } : { state: "there", stat };
}

function keyFrom({ mtimeMs, size, ino }: fs.Stats): string {
  return String(mtimeMs) + ":" + String(size) + ":" + String(ino);
}

function keyPart(file: string): string {
  const looked = lookAt(file);
  return looked.state === "there" ? keyFrom(looked.stat) : looked.state;
}

function isFromTheDisk(error: unknown): boolean {
  return error instanceof Error && "code" in error;
}

function folderOf(dir: string, id: string): { readonly folder: string } | "damaged" | "unreadable" {
  try {
    return { folder: reviewDir(dir, id) };
  } catch (error) {
    return isFromTheDisk(error) ? "unreadable" : "damaged";
  }
}

function countedPages(pages: readonly unknown[]): CountedPage[] {
  const found: CountedPage[] = [];
  for (const page of pages) {
    if (!isJsonObject(page)) continue;
    const at = typeof page["path"] === "string" ? page["path"] : null;
    if (found.some((one) => one.path === at)) continue;
    const items = page["items"];
    found.push({ title: textOrNull(page["title"]), path: at, count: Array.isArray(items) ? items.length : 0 });
  }
  return found;
}

function projectedOf(value: unknown): Projected | null {
  if (!isJsonObject(value) || !Array.isArray(value["pages"])) return null;
  const pages: unknown[] = value["pages"];
  let title: string | null = null;
  let waiting = 0;
  let ready = 0;
  let total = 0;
  for (const page of pages) {
    if (!isJsonObject(page)) continue;
    if (title === null && typeof page["title"] === "string" && page["title"].trim() !== "") title = page["title"].trim();
    const items = page["items"];
    const listed: readonly unknown[] = Array.isArray(items) ? items : [];
    for (const item of listed) {
      total += 1;
      if (!isJsonObject(item) || item["state"] !== STATE.READY) continue;
      ready += 1;
      if (isUnansweredReady({ state: STATE.READY, reply: item["reply"], handled_not_on_page: Boolean(item["handled_not_on_page"]) })) {
        waiting += 1;
      }
    }
  }
  const review = isJsonObject(value["review"]) ? value["review"] : {};
  return {
    counts: { title, pages: countedPages(pages), waiting, ready, total, ended: Boolean(review["ended_at"]) },
    generatedMs: msOf(value["generated_at"]),
    sessionId: typeof review["agent_session_id"] === "string" ? review["agent_session_id"] : null
  };
}

function isEvent(value: unknown): value is LoggedEvent {
  return isJsonObject(value);
}

function eventsIn(text: string): LoggedEvent[] {
  const events: LoggedEvent[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const event: unknown = JSON.parse(line);
      if (isEvent(event)) events.push(event);
    } catch {
      continue;
    }
  }
  return events;
}

function* foldedInPieces(file: string, size: number): Generator<undefined, ReviewFold> {
  const fold = createFold();
  const fd = fs.openSync(file, "r");
  try {
    let carry: Buffer = Buffer.alloc(0);
    for (let at = 0; at < size; at += LOG_PIECE_BYTES) {
      const piece = Buffer.alloc(Math.min(LOG_PIECE_BYTES, size - at));
      fs.readSync(fd, piece, 0, piece.length, at);
      const joined = Buffer.concat([carry, piece]);
      const cut = joined.lastIndexOf(NEWLINE) + 1;
      foldEvents(fold, eventsIn(joined.subarray(0, cut).toString("utf8")));
      carry = joined.subarray(cut);
      yield;
    }
    return foldEvents(fold, eventsIn(carry.toString("utf8")));
  } finally {
    fs.closeSync(fd);
  }
}

function originsOf(value: unknown): string[] {
  const listed: readonly unknown[] = Array.isArray(value) ? value : [];
  return listed.filter((origin) => typeof origin === "string" && WEB_ORIGIN.test(origin)).map(String);
}

export function createReviewReader(options: ReviewReaderOptions): ReviewReader {
  const { dir, ownPages } = options;
  const readFile: ReadText = options.readFile ?? ((file, encoding) => fs.readFileSync(file, encoding));

  const metas = new Map<string, Kept<ReviewMeta | null>>();
  const jsons = new Map<string, Kept<Projected | null>>();
  const folds = new Map<string, Kept<Projected | null>>();
  const works = new Map<string, Kept<number | null>>();

  function exists(file: string): boolean {
    return fs.existsSync(file);
  }

  function sourceOf(meta: ReviewMeta | null): string | null {
    const first = textOrNull(meta?.source_path);
    if (first === null || exists(first)) return first;
    const listed: readonly unknown[] = Array.isArray(meta?.source_paths) ? meta.source_paths : [];
    return listed.map(textOrNull).find((other) => other !== null && other !== first && exists(other)) ?? first;
  }

  function keyOf(id: string): string {
    const folder = path.join(reviewsRoot(dir), assertSafeReviewId(id));
    return keyPart(path.join(folder, FILES.events)) + "|" + keyPart(path.join(folder, FILES.review));
  }

  function* reading(id: string, held: ReviewMeta | null): Generator<undefined, ReadReview> {
    const at = folderOf(dir, id);
    let damaged = at === "damaged";
    let certain = at !== "unreadable";
    const folder = typeof at === "string" ? null : at.folder;

    let meta = held;
    if (meta === null && folder !== null) {
      const file = path.join(folder, FILES.meta);
      const looked = lookAt(file);
      const before = looked.state === "there" ? metas.get(file) : undefined;
      if (looked.state === "there" && before?.key === keyFrom(looked.stat)) {
        meta = before.value;
        damaged = damaged || meta === null;
      } else {
        const found = findOwnJson(file, readFile);
        if (found.state === "unreadable") certain = false;
        else if (found.state === "read") {
          const token = textOrNull(found.value["token"]) ?? "";
          meta = parseMeta(id, { ...found.value, token } satisfies JsonObject);
        } else damaged = true;
        if (looked.state === "there" && found.state !== "unreadable") metas.set(file, { key: keyFrom(looked.stat), value: meta });
      }
    }

    const events = folder === null ? null : lookAt(path.join(folder, FILES.events));
    const json = folder === null ? null : lookAt(path.join(folder, FILES.review));
    if (events?.state === "unreadable" || json?.state === "unreadable") certain = false;
    if (events?.state === "damaged" || json?.state === "damaged") damaged = true;

    let stored: Json | null = null;
    if (folder !== null && json?.state === "there") {
      const file = path.join(folder, FILES.review);
      const key = keyFrom(json.stat);
      let known = jsons.get(file);
      if (known?.key !== key) {
        try {
          known = { key, value: projectedOf(JSON.parse(readFile(file, "utf8"))) };
        } catch (error) {
          const code = error instanceof Error && "code" in error ? error.code : null;
          if (code === null || code === "EISDIR") known = { key, value: null };
          else certain = false;
        }
        if (known?.key === key) jsons.set(file, known);
      }
      if (known?.key === key) {
        if (known.value === null) damaged = true;
        else stored = { value: known.value, mtimeMs: json.stat.mtimeMs };
      }
    }

    const log = folder !== null && events?.state === "there" ? { file: path.join(folder, FILES.events), stat: events.stat } : null;
    let workMs: number | null = null;
    if (log !== null) {
      const key = keyFrom(log.stat);
      const known = works.get(log.file);
      try {
        workMs = known?.key === key ? known.value : newestWorkIn(log.file, log.stat.size);
        works.set(log.file, { key, value: workMs });
      } catch {
        certain = false;
      }
    }
    const createdMs = msOf(meta?.created_at);
    const generatedMs = stored?.value.generatedMs ?? null;
    const lastMs = workMs ?? generatedMs ?? createdMs ?? 0;

    const logIsNewer = log !== null && (stored === null || log.stat.mtimeMs > stored.mtimeMs);
    let projected: Projected | null = null;
    if (log !== null && logIsNewer && log.stat.size <= CATALOG.REPROJECT_MAX_BYTES) {
      const key = keyFrom(log.stat);
      const known = folds.get(log.file);
      if (known?.key === key) {
        projected = known.value;
        if (projected === null) damaged = true;
      } else {
        try {
          const fold = yield* foldedInPieces(log.file, log.stat.size);
          projected = projectedOf(projectFold(id, fold));
          folds.set(log.file, { key, value: projected });
        } catch (error) {
          if (isFromTheDisk(error)) certain = false;
          else folds.set(log.file, { key, value: null });
        }
        if (certain && projected === null) damaged = true;
      }
    }

    let counts = NO_COUNTS;
    let countsAsOfMs: number | null = null;
    let sessionFromJson: string | null = null;
    if (projected !== null) {
      ({ counts } = projected);
      countsAsOfMs = lastMs;
      sessionFromJson = projected.sessionId;
    } else if (stored !== null) {
      counts = stored.value.counts;
      countsAsOfMs = logIsNewer ? Math.min(generatedMs ?? stored.mtimeMs, lastMs) : lastMs;
      sessionFromJson = stored.value.sessionId;
    }

    const servedPath = textOrNull(meta?.target_path);
    const owner = meta === null ? (sessionFromJson ?? LEGACY) : (textOrNull(meta.agent_session_id) ?? LEGACY);
    const sourcePath = sourceOf(meta);
    return {
      certain,
      metaRead: meta !== null,
      facts: {
        id,
        unreadable: damaged,
        sessionId: isSafeId(owner) ? owner : LEGACY,
        createdMs,
        lastMs,
        countsAsOfMs,
        summary: ownPages.first(counts, servedPath, textOrNull(meta?.source_path)),
        docPath: sourcePath ?? servedPath,
        sourcePath,
        servedPath,
        notes: meta?.notes === true,
        retired: typeof meta?.retired_at === "string",
        origins: originsOf(meta?.['origins'])
      }
    };
  }

  return { keyOf, reading };
}
