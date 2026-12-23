/*
 * read-when: Changing how a review is read off the disk, or what happens when its meta.json is damaged or missing.
 */

import fs from "node:fs";
import { EVENT, EVENT_FIELD } from "../../contract/events.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { parseMeta } from "./review-files.ts";
import { LEGACY_OWNER, reviewOf } from "./review-record.ts";
import type { Review } from "./review-record.ts";
import { eventsPath, FILES, metaPath, writeAtomic } from "./state-dir.ts";

export const MAKING_MS: number = 60 * 1000;

export type FoundReview =
  | { readonly state: "read"; readonly review: Review }
  | { readonly state: "none" }
  | { readonly state: "unreadable"; readonly why: string }
  | { readonly state: "damaged"; readonly why: string };

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function bytesOf(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function withoutMeta(dir: string, id: SafeId, nowMs: number): FoundReview {
  let writtenAt: number;
  try {
    writtenAt = fs.statSync(eventsPath(dir, id)).mtimeMs;
  } catch (error) {
    return isMissing(error) ? { state: "none" } : { state: "unreadable", why: messageOf(error) };
  }
  if (nowMs - writtenAt < MAKING_MS) return { state: "none" };
  return { state: "damaged", why: "its " + FILES.meta + " is missing" };
}

export function readReview(dir: string, id: SafeId, nowMs: number): FoundReview {
  let bytes: Buffer | null;
  try {
    bytes = bytesOf(metaPath(dir, id));
  } catch (error) {
    return { state: "unreadable", why: messageOf(error) };
  }
  if (bytes === null) return withoutMeta(dir, id, nowMs);
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    return { state: "damaged", why: "its " + FILES.meta + " is corrupt (" + messageOf(error) + ")" };
  }
  const meta = parseMeta(id, value);
  if (meta === null || meta.token === "") return { state: "damaged", why: "its " + FILES.meta + " carries no token" };
  return { state: "read", review: reviewOf(id, meta) };
}

function originOf(event: LoggedEvent): string | null {
  const payload = event["payload"];
  const origin = event["origin"] || (isJsonObject(payload) ? payload["origin"] : null);
  return typeof origin === "string" ? origin : null;
}

export function reviewFromLog(id: SafeId, events: readonly LoggedEvent[]): Review | null {
  let token = "";
  let session = LEGACY_OWNER;
  let createdAt = "";
  let notes = false;
  const origins = new Set<string>();
  for (const event of events) {
    const type = event.event;
    const owner = event["agent_session_id"];
    if ((type === EVENT.REVIEW_CREATED || type === EVENT.REVIEW_ADOPTED) && typeof owner === "string") session = owner;
    if (type === EVENT.REVIEW_CREATED) {
      const carried = event["token"];
      const at = event[EVENT_FIELD.TS];
      if (typeof carried === "string" && carried !== "") token = carried;
      if (createdAt === "" && typeof at === "string") createdAt = at;
      notes = notes || event["notes"] === true;
    }
    if (type === EVENT.ORIGIN_REGISTERED || type === EVENT.ORIGIN_REMOVED) {
      const origin = originOf(event);
      if (origin === null) continue;
      if (type === EVENT.ORIGIN_REGISTERED) origins.add(origin);
      else origins.delete(origin);
    }
  }
  if (token === "") return null;
  return reviewOf(id, { id, token, origins: [...origins], agent_session_id: session, notes, created_at: createdAt });
}

export function keepDamaged(dir: string, id: SafeId): void {
  const file = metaPath(dir, id);
  const bytes = bytesOf(file);
  if (bytes !== null) writeAtomic(file + ".damaged", bytes);
}
