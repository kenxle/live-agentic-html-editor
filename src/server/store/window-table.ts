/*
 * read-when: Changing windows.json, the file that remembers which window holds each review, or how a command tells that somebody is reviewing.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { ensureDir, windowsPath, writeAtomic } from "./state-dir.ts";

export const STALE_AFTER_MS: number = 30 * 1000;
export const QUIET_STALE_AFTER_MS: number = 390 * 1000;
export const LIVE_WINDOW_MS: number = 120 * 1000;

export interface Holder {
  readonly window_id: string;
  readonly session_secret: string;
  readonly since: string;
  readonly since_ms: number;
  readonly last_seen: number;
  readonly quiet: boolean;
  readonly deposed_secret: string | null;
  readonly unconfirmed: boolean;
  readonly claim_nonce: string | null;
}

export interface TableEntry {
  readonly holder: Holder;
  readonly stalledMs: number;
}

export interface HolderTable {
  readonly savedAt: number | null;
  readonly holders: ReadonlyMap<string, TableEntry>;
}

export interface QuietReview {
  readonly review: string;
  readonly quiet_ms: number;
}

interface Sessions {
  readonly savedAt: number | null;
  readonly entries: readonly (readonly [string, JsonObject])[];
}

export function windowOf(holder: Pick<Holder, "quiet">): number {
  return holder.quiet ? QUIET_STALE_AFTER_MS : STALE_AFTER_MS;
}

function sessionsIn(dir: string): Sessions {
  const nothing: Sessions = { savedAt: null, entries: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(windowsPath(dir), "utf8"));
  } catch {
    return nothing;
  }
  if (!isJsonObject(parsed)) return nothing;
  const sessions = parsed["sessions"];
  if (!isJsonObject(sessions)) return nothing;
  const saved = parsed["saved_at"];
  const savedAt = typeof saved === "string" ? Date.parse(saved) : Number.NaN;
  return {
    savedAt: Number.isFinite(savedAt) ? savedAt : null,
    entries: Object.entries(sessions).flatMap(([id, one]) => (isJsonObject(one) ? [[id, one] as const] : []))
  };
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function entryOf(raw: JsonObject): TableEntry | null {
  const secret = raw["session_secret"];
  const lastSeen = raw["last_seen"];
  if (typeof secret !== "string" || secret === "" || typeof lastSeen !== "number") return null;
  const since = raw["since"];
  const sinceMs = raw["since_ms"];
  const stalled = raw["stalled_ms"];
  return {
    stalledMs: typeof stalled === "number" && stalled > 0 ? stalled : 0,
    holder: {
      window_id: textOrNull(raw["window_id"]) ?? "unknown",
      session_secret: secret,
      since: typeof since === "string" && since !== "" ? since : new Date(lastSeen).toISOString(),
      since_ms: typeof sinceMs === "number" ? sinceMs : lastSeen,
      last_seen: lastSeen,
      quiet: raw["quiet"] === true,
      deposed_secret: textOrNull(raw["deposed_secret"]),
      unconfirmed: raw["unconfirmed"] === true,
      claim_nonce: textOrNull(raw["claim_nonce"])
    }
  };
}

export function readTable(dir: string): HolderTable {
  const { savedAt, entries } = sessionsIn(dir);
  const holders = new Map<string, TableEntry>();
  for (const [id, raw] of entries) {
    const entry = isSafeId(id) ? entryOf(raw) : null;
    if (entry !== null) holders.set(id, entry);
  }
  return { savedAt, holders };
}

function written({ holder, stalledMs }: TableEntry): JsonObject {
  return {
    window_id: holder.window_id,
    session_secret: holder.session_secret,
    since: holder.since,
    since_ms: holder.since_ms,
    last_seen: holder.last_seen,
    quiet: holder.quiet,
    deposed_secret: holder.deposed_secret,
    unconfirmed: holder.unconfirmed,
    claim_nonce: holder.unconfirmed ? holder.claim_nonce : null,
    ...(stalledMs > 0 ? { stalled_ms: stalledMs } : {})
  };
}

export function writeTable(dir: string, holders: ReadonlyMap<string, TableEntry>, nowMs: number): void {
  if (!fs.existsSync(dir)) return;
  const payload = {
    version: 1,
    saved_at: new Date(nowMs).toISOString(),
    sessions: Object.fromEntries([...holders].map(([id, entry]) => [id, written(entry)]))
  };
  ensureDir(dir);
  writeAtomic(windowsPath(dir), JSON.stringify(payload, null, 2) + "\n");
}

export function readLiveHolders(dir: string, withinMs: number = LIVE_WINDOW_MS, nowMs: number = Date.now()): QuietReview[] {
  return sessionsIn(dir)
    .entries.flatMap(([review, one]) => {
      const lastSeen = one["last_seen"];
      if (typeof lastSeen !== "number" || nowMs - lastSeen > withinMs) return [];
      return [{ review, quiet_ms: nowMs - lastSeen }];
    })
    .sort((a, b) => a.quiet_ms - b.quiet_ms);
}

export function liveReviewerSentence(holders: readonly QuietReview[], options: { readonly forced?: boolean } = {}): string {
  const [first, ...rest] = holders;
  if (first === undefined) return "";
  const seconds = Math.max(0, Math.round(first.quiet_ms / 1000));
  const who =
    "A reviewer has a page open on this helper (review " +
    first.review +
    ", last seen " +
    String(seconds) +
    "s ago)" +
    (rest.length > 0 ? ", and " + String(rest.length) + " more" : "") +
    ".";
  if (options.forced === true) {
    return who + " Replacing the helper anyway, because --restart was asked for; their page reconnects on its own.";
  }
  return who + " Leaving the running helper in place; it is older than the code on disk. Restart it when they are done: lahe serve --restart";
}
