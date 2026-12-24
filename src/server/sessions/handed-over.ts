/*
 * read-when: Changing how long an agent counts as there after its monitor gave it work.
 */

import path from "node:path";
import { findOwnJson } from "../store/found-file.ts";
import { agentSessionsRoot, assertSafeReviewId, ensureAgentSessionDir, writeAtomic } from "../store/state-dir.ts";

export const HANDED_OVER_FILE = "handed-over.json";

export interface HandedOver {
  readonly at: string;
  readonly handoff_rev: number;
}

export function handedOverFrom(value: Readonly<Record<string, unknown>>): HandedOver | null {
  const { at, handoff_rev: rev } = value;
  return typeof at === "string" && typeof rev === "number" ? { at, handoff_rev: rev } : null;
}

export function noteHandOver(dir: string, session: string, handoffRev: number, nowMs: number): void {
  const note: HandedOver = { at: new Date(nowMs).toISOString(), handoff_rev: handoffRev };
  writeAtomic(path.join(ensureAgentSessionDir(dir, session), HANDED_OVER_FILE), JSON.stringify(note, null, 2) + "\n");
}

export function readHandedOver(dir: string, session: string): HandedOver | null {
  try {
    const found = findOwnJson(path.join(agentSessionsRoot(dir), assertSafeReviewId(session), HANDED_OVER_FILE));
    return found.state === "read" ? handedOverFrom(found.value) : null;
  } catch {
    return null;
  }
}

export function handedOverWithin(note: HandedOver | null | undefined, handoffRev: number, nowMs: number, windowMs: number): boolean {
  if (note?.handoff_rev !== handoffRev) return false;
  const at = Date.parse(note.at);
  return !Number.isNaN(at) && nowMs - at <= windowMs;
}
