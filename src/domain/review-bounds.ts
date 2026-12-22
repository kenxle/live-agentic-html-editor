/*
 * read-when: Changing how long a piece of page text or agent text may be in review.json, the Copy text or the rail, or how a cut shows.
 */

export const BEFORE_MAX = 2000;
export const CONTEXT_MAX = 400;
export const REPLY_TEXT_MAX = 20000;
export const REPLY_FILES_MAX = 100;
export const AFTER_HISTORY_MAX = 50;
export const TRUNCATION_MARKER = "[... bounded here. {n} more characters of page text.]";

export interface BoundHistoryEntry {
  readonly rev: number | null;
  readonly after: string | null;
  readonly after_html: string | null;
  readonly at: unknown;
}

interface Printable {
  toString(): string;
}

function isPrintable(value: unknown): value is Printable {
  return value !== null && value !== undefined;
}

export function truncationMarker(n: number): string {
  return TRUNCATION_MARKER.replace("{n}", String(n));
}

function cut(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max) + " " + truncationMarker(text.length - max);
}

export function boundData(value: unknown, max: number = BEFORE_MAX): string | null {
  return isPrintable(value) ? cut(String(value), max) : null;
}

export function boundFiles(files: unknown): string[] {
  const list: readonly unknown[] = Array.isArray(files) ? files : [];
  const out: string[] = [];
  for (const file of list) {
    if (out.length >= REPLY_FILES_MAX) break;
    if (typeof file === "string") out.push(cut(file, CONTEXT_MAX));
  }
  return out;
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

export function boundHistory(history: unknown): BoundHistoryEntry[] {
  const list: readonly unknown[] = Array.isArray(history) ? history : [];
  return list
    .slice(-AFTER_HISTORY_MAX)
    .filter(isObject)
    .map((entry) => ({
      rev: typeof entry["rev"] === "number" ? entry["rev"] : null,
      after: boundData(entry["after"]),
      after_html: boundData(entry["after_html"]),
      at: entry["at"] || null
    }));
}
