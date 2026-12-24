/*
 * read-when: Changing how the Stop hook tells which sessions an agent started from its transcript.
 */

import fs from "node:fs";
import { isSafeId } from "../../contract/safe-id.ts";

export const TRANSCRIPT_CAP_BYTES: number = 32 * 1024 * 1024;
export const CHUNK_BYTES: number = 4 * 1024 * 1024;

const OVERLAP_BYTES = 4096;
const ID = "s_[A-Za-z0-9_-]{1,62}";
const FOLDER_WORD = "('[^']*'|[A-Za-z0-9_@%+=:,./-]+)";
const MONITOR = new RegExp("lahe monitor((?: --session " + ID + ")+)(?: --state-dir " + FOLDER_WORD + ")?", "g");
const STARTED = new RegExp("session {3}(" + ID + ") {2}\\(started for this agent\\)", "g");
const STARTED_JSON = new RegExp('\\\\*"session\\\\*":\\\\*"(' + ID + ')\\\\*",\\\\*"session_created\\\\*":true', "g");
const TAKEN_OVER = new RegExp("agent session (" + ID + ") taken over explicitly[^]{0,600}?handoff +(\\d+)", "g");
const EACH_ID = new RegExp(ID, "g");

export interface Claim {
  readonly stateDirs: ReadonlySet<string>;
  readonly takeoverRevs: ReadonlySet<number>;
}

interface OpenClaim extends Claim {
  readonly stateDirs: Set<string>;
  readonly takeoverRevs: Set<number>;
}
type Claims = Map<string, OpenClaim>;

function claimOf(claims: Claims, id: string | undefined): OpenClaim | null {
  if (!isSafeId(id)) return null;
  const claim = claims.get(id) ?? { stateDirs: new Set<string>(), takeoverRevs: new Set<number>() };
  claims.set(id, claim);
  return claim;
}

function unquoted(word: string): string {
  return word.startsWith("'") ? word.slice(1, -1) : word;
}

function readClaims(text: string, claims: Claims): void {
  for (const [, ids, folder] of text.matchAll(MONITOR)) {
    const dir = folder === undefined ? "" : unquoted(folder);
    for (const id of ids?.match(EACH_ID) ?? []) {
      const claim = claimOf(claims, id);
      if (dir !== "") claim?.stateDirs.add(dir);
    }
  }
  for (const [, id] of text.matchAll(STARTED)) claimOf(claims, id);
  for (const [, id] of text.matchAll(STARTED_JSON)) claimOf(claims, id);
  for (const [, id, rev] of text.matchAll(TAKEN_OVER)) claimOf(claims, id)?.takeoverRevs.add(Number(rev));
}

export function scanTranscript(file: string, options: { readonly capBytes?: number | undefined } = {}): ReadonlyMap<string, Claim> {
  const claims: Claims = new Map();
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const floor = Math.max(0, size - (options.capBytes ?? TRANSCRIPT_CAP_BYTES));
    const buffer = Buffer.alloc(CHUNK_BYTES + OVERLAP_BYTES);
    for (let end = size; end > floor; ) {
      const start = Math.max(floor, end - CHUNK_BYTES);
      const read = fs.readSync(fd, buffer, 0, end - start + Math.min(OVERLAP_BYTES, size - end), start);
      readClaims(buffer.toString("latin1", 0, read), claims);
      end = start;
    }
  } finally {
    fs.closeSync(fd);
  }
  return claims;
}
