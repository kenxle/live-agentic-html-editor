/*
 * read-when: Changing how an old page server's record vouches for a review's file.
 */

import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { coveragePath, SCHEMA, spellingsOf } from "../sites/static-servers.ts";
import { findOwnJson, isMissing } from "../store/found-file.ts";
import { staticServersRoot } from "../store/state-dir.ts";
import type { OldServerRecord } from "./site-plan.ts";

export interface OldServers {
  readonly records: readonly OldServerRecord[];
  readonly bad: boolean;
}

export interface OldServersSeen {
  of(sessionId: string): OldServers;
  again(sessionId: string): void;
  certain(sessionId: string): boolean;
}

const RECORD_NAME = /^ss_[A-Za-z0-9_-]+\.json$/;
const LEGACY = "legacy";
const NONE: OldServers = { records: [], bad: false };

function field(record: OldServerRecord, name: string): unknown {
  const value: unknown = record;
  return isJsonObject(value) ? value[name] : undefined;
}

export function covering(records: readonly OldServerRecord[], file: string): OldServerRecord | null {
  let best: OldServerRecord | null = null;
  const spellings = spellingsOf(file);
  for (const record of records) {
    const value: unknown = record;
    if (!isJsonObject(value) || coveragePath(value, spellings) === null) continue;
    if (best === null) best = record;
    else if (Boolean(field(best, "stopped_at")) !== Boolean(value["stopped_at"])) {
      if (!value["stopped_at"]) best = record;
    } else if (textOf(value["started_at"]) > textOf(field(best, "started_at"))) {
      best = record;
    }
  }
  return best;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isRecordOf(value: JsonObject, sessionId: string): value is JsonObject & OldServerRecord {
  return value["schema"] === SCHEMA && value["session_id"] === sessionId && isSafeId(value["id"]) && typeof value["root"] === "string";
}

function read(dir: string, sessionId: string): OldServers | null {
  let folder: string;
  let names: string[];
  try {
    folder = staticServersRoot(dir, sessionId);
  } catch (error) {
    return error instanceof Error && "code" in error ? null : { records: [], bad: true };
  }
  try {
    names = fs.readdirSync(folder);
  } catch (error) {
    return isMissing(error) ? NONE : null;
  }
  const records: OldServerRecord[] = [];
  let bad = false;
  for (const name of names.filter((one) => RECORD_NAME.test(one)).sort()) {
    const found = findOwnJson(path.join(folder, name));
    if (found.state === "unreadable") return null;
    if (found.state === "read" && isRecordOf(found.value, sessionId)) records.push(found.value);
    else if (found.state !== "none") bad = true;
  }
  return { records, bad };
}

export function createOldServers(dir: string): OldServersSeen {
  const held = new Map<string, OldServers>();
  const stale = new Set<string>();
  const failed = new Set<string>();

  function of(sessionId: string): OldServers {
    if (sessionId === LEGACY || !isSafeId(sessionId)) return NONE;
    const before = held.get(sessionId);
    if (before !== undefined && !stale.has(sessionId)) return before;
    const found = read(dir, sessionId);
    if (found === null) {
      failed.add(sessionId);
      return before ?? NONE;
    }
    failed.delete(sessionId);
    stale.delete(sessionId);
    const kept = before !== undefined && isDeepStrictEqual(before, found) ? before : found;
    held.set(sessionId, kept);
    return kept;
  }

  return {
    of,
    again: (sessionId) => {
      stale.add(sessionId);
    },
    certain: (sessionId) => !failed.has(sessionId)
  };
}
