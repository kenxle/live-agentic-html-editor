/*
 * read-when: Changing which agent session the Library hands its requests to, or the file that says so.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { catalogAttachPath, ensureDir, writeAtomic } from "../store/state-dir.ts";

const SCHEMA = 1;

export interface Attach {
  readonly schema: 1;
  readonly session: SafeId;
  readonly at: string | null;
}

export function writeAttach(dir: string, sessionId: string, nowMs: number): Attach {
  if (!isSafeId(sessionId)) throw new Error("invalid agent session id " + JSON.stringify(sessionId));
  ensureDir(dir);
  const record = { schema: SCHEMA, session: sessionId, at: new Date(nowMs).toISOString() } as const;
  writeAtomic(catalogAttachPath(dir), JSON.stringify(record) + "\n");
  return record;
}

export function readAttach(dir: string): Attach | null {
  const file = catalogAttachPath(dir);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isJsonObject(parsed) || parsed["schema"] !== SCHEMA) return null;
  const session = parsed["session"];
  if (!isSafeId(session)) return null;
  const at = parsed["at"];
  return { schema: SCHEMA, session, at: typeof at === "string" ? at : null };
}
