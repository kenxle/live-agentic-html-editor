/*
 * read-when: Changing how reply files are found and read, or when an agent's answer is ignored or never seen.
 */

import fs from "node:fs";
import { agentFromFilename, nextReadOffset, splitCompleteLines } from "../../contract/replies.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { replyFilePath, reviewDir } from "./state-dir.ts";

export interface ReplyFile {
  readonly file: string;
  readonly agent: SafeId | null;
  readonly path: string;
}

export interface IgnoredFile {
  readonly file: string;
  readonly reason: string;
}

export interface ReadLines {
  readonly lines: readonly string[];
  readonly offset: number;
  readonly refolded: boolean;
}

const CHUNK_BYTES = 64 * 1024;
const NEWLINE = 0x0a;

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

export function discover(dir: string, reviewId: string): { readonly files: readonly ReplyFile[]; readonly ignored: readonly IgnoredFile[] } {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(reviewDir(dir, reviewId), { withFileTypes: true });
  } catch (error) {
    if (codeOf(error) === "ENOENT") return { files: [], ignored: [] };
    throw error;
  }
  const files: ReplyFile[] = [];
  const ignored: IgnoredFile[] = [];
  for (const entry of entries) {
    const name = entry.name;
    if (!entry.isFile() || !name.startsWith("replies") || !name.endsWith(".jsonl")) continue;
    const parsed = agentFromFilename(name);
    if (!parsed.ok) {
      ignored.push({ file: name, reason: parsed.reason });
      continue;
    }
    try {
      files.push({ file: name, agent: parsed.agent, path: replyFilePath(dir, reviewId, name) });
    } catch (error) {
      ignored.push({ file: name, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { files, ignored };
}

function bytesFrom(file: string, from: number): Buffer {
  const fd = fs.openSync(file, "r");
  try {
    const chunks: Buffer[] = [];
    let at = from;
    for (;;) {
      const buffer = Buffer.alloc(CHUNK_BYTES);
      const got = fs.readSync(fd, buffer, 0, CHUNK_BYTES, at);
      if (got <= 0) break;
      chunks.push(buffer.subarray(0, got));
      at += got;
    }
    return Buffer.concat(chunks);
  } finally {
    fs.closeSync(fd);
  }
}

export function readFrom(file: string, offset: number): ReadLines {
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return { lines: [], offset: 0, refolded: false };
    throw error;
  }
  const next = nextReadOffset(offset, size);
  if (size === next.offset) return { lines: [], offset: next.offset, refolded: next.refold };
  const bytes = bytesFrom(file, next.offset);
  const whole = bytes.lastIndexOf(NEWLINE) + 1;
  const { lines } = splitCompleteLines(bytes.toString("utf8", 0, whole));
  return { lines, offset: next.offset + whole, refolded: next.refold };
}
