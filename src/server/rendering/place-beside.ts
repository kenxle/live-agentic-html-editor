/*
 * read-when: Changing when a font, the diagram script or a style's file is written beside a page, or when a stale copy stays.
 */

import fs from "node:fs";
import { assertNotSymlink, writeAtomic } from "../store/state-dir.ts";

export interface Original {
  readonly stat: fs.Stats;
  readonly read: () => Uint8Array;
}

interface Seen {
  readonly original: string;
  readonly copy: string;
}

const seen = new Map<string, Seen>();

function identity(stat: fs.Stats): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

function sameBytes(target: string, copy: fs.Stats, original: Original): boolean {
  if (!copy.isFile() || copy.nlink !== 1 || copy.size !== original.stat.size) return false;
  return fs.readFileSync(target).equals(original.read());
}

export function placeBeside(target: string, original: Original): "written" | "already-there" {
  const copy = lstatOrNull(target);
  if (copy?.isSymbolicLink() === true) assertNotSymlink(target);
  const source = identity(original.stat);
  const before = seen.get(target);
  if (copy !== null) {
    if (before?.original === source && before.copy === identity(copy)) return "already-there";
    if (before === undefined && sameBytes(target, copy, original)) {
      seen.set(target, { original: source, copy: identity(copy) });
      return "already-there";
    }
  }
  writeAtomic(target, original.read());
  seen.set(target, { original: source, copy: identity(fs.lstatSync(target)) });
  return "written";
}

export function placeFile(target: string, source: string): "written" | "already-there" {
  return placeBeside(target, { stat: fs.lstatSync(source), read: () => fs.readFileSync(source) });
}
