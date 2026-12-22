/*
 * read-when: Changing how a style's files and folders are opened and checked, or when one is refused as a symlink, too large or unreadable.
 */

import fs from "node:fs";
import path from "node:path";
import { refuse } from "./style-check.ts";
import type { Refusal } from "./style-check.ts";

export interface KeptFile {
  readonly stat: fs.Stats;
  readonly bytes: Buffer;
}

export interface ReadOptions {
  readonly servedFrom?: string | undefined;
  readonly kept?: KeptFile | undefined;
}

export type FileRead = { readonly ok: true; readonly file: KeptFile; readonly unchanged: boolean } | Refusal;

function codeOf(error: unknown): string {
  return error instanceof Error && "code" in error ? String(error.code) : String(error);
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    const code = codeOf(error);
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

function sizeWords(bytes: number): string {
  return bytes >= 1024 * 1024 ? String(bytes / (1024 * 1024)) + " MB" : String(bytes / 1024) + " KB";
}

function missing(label: string): Refusal {
  return { ok: false, missing: true, reason: label + " is missing" };
}

function symlinked(label: string): Refusal {
  return refuse(label + " is a symlink; a style's files are read from real files only");
}

function notAFile(label: string): Refusal {
  return { ok: false, notAFile: true, reason: label + " is not a regular file" };
}

function tooLarge(label: string, size: number, limit: number): Refusal {
  return refuse(label + " is too large: " + String(size) + " bytes, and the limit is " + sizeWords(limit));
}

function unchangedSince(kept: fs.Stats, stat: fs.Stats): boolean {
  return (
    kept.size === stat.size &&
    kept.mtimeMs === stat.mtimeMs &&
    kept.ctimeMs === stat.ctimeMs &&
    kept.ino === stat.ino &&
    kept.dev === stat.dev
  );
}

export function readOnce(file: string, limit: number, label: string, options: ReadOptions = {}): FileRead {
  let looked: fs.Stats | null;
  try {
    looked = lstatOrNull(file);
  } catch (error) {
    return refuse(label + " cannot be read (" + codeOf(error) + ")");
  }
  if (looked === null) return missing(label);
  if (looked.isSymbolicLink()) return symlinked(label);
  if (!looked.isFile()) return notAFile(label);
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (error) {
    const code = codeOf(error);
    if (code === "ELOOP") return symlinked(label);
    if (code === "ENOENT") return missing(label);
    return refuse(label + " cannot be read (" + code + ")");
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return notAFile(label);
    const { servedFrom, kept } = options;
    if (servedFrom !== undefined && stat.nlink > 1) return refuse(label + " has more than one hard link");
    if (stat.size > limit) return tooLarge(label, stat.size, limit);
    if (servedFrom !== undefined) {
      let real: string;
      try {
        real = fs.realpathSync(file);
      } catch {
        return refuse(label + " cannot be resolved");
      }
      if (!real.startsWith(servedFrom + path.sep)) return refuse(label + " resolves outside the styles folder");
    }
    if (kept !== undefined && unchangedSince(kept.stat, stat)) {
      return { ok: true, file: { stat, bytes: kept.bytes }, unchanged: true };
    }
    const bytes = fs.readFileSync(fd);
    if (bytes.length > limit) return tooLarge(label, bytes.length, limit);
    return { ok: true, file: { stat, bytes }, unchanged: false };
  } finally {
    fs.closeSync(fd);
  }
}

export function checkFolder(folder: string, label: string): { readonly ok: true } | Refusal {
  let looked: fs.Stats | null;
  try {
    looked = lstatOrNull(folder);
  } catch (error) {
    return refuse(label + " cannot be read (" + codeOf(error) + ")");
  }
  if (looked === null) return missing(label);
  if (looked.isSymbolicLink()) return refuse(label + " is a symlink; a style is read from real folders only");
  if (!looked.isDirectory()) return refuse(label + " is not a folder");
  return { ok: true };
}

export function sortedNames(folder: string): string[] {
  return fs.readdirSync(folder).sort();
}
