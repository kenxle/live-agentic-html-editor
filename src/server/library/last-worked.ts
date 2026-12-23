/*
 * read-when: Changing what counts as work on a document, or when a review's last-worked time is wrong.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { CATALOG } from "../../contract/library.ts";

const PIECE_BYTES = 64 * 1024;
const NOT_WORK: ReadonlySet<string> = new Set(CATALOG.NOT_WORK_EVENTS);

function workTime(line: string): number | null {
  if (line.trim() === "") return null;
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isJsonObject(event)) return null;
  const name = event["event"];
  const at = event["ts"];
  if (typeof name !== "string" || NOT_WORK.has(name) || typeof at !== "string") return null;
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? null : ms;
}

export function newestWorkIn(file: string, size: number): number | null {
  const fd = fs.openSync(file, "r");
  try {
    let end = size;
    let carry = "";
    let scanned = 0;
    while (end > 0 && scanned < CATALOG.REPROJECT_MAX_BYTES) {
      const length = Math.min(end, PIECE_BYTES);
      const piece = Buffer.alloc(length);
      fs.readSync(fd, piece, 0, length, end - length);
      end -= length;
      scanned += length;
      const lines = (piece.toString("utf8") + carry).split("\n");
      carry = end > 0 ? (lines.shift() ?? "") : "";
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const ms = workTime(lines[i] ?? "");
        if (ms !== null) return ms;
      }
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}
