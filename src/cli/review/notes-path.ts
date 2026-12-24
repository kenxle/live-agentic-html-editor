/*
 * read-when: Changing which paths lahe write may create or open.
 */

import fs from "node:fs";
import path from "node:path";
import { isMarkdown } from "../../server/rendering/markdown-source.ts";

export type NotesPath =
  | { readonly state: "ready"; readonly file: string; readonly folder: string; readonly created: boolean }
  | { readonly state: "refused"; readonly why: string };

function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function lookAt(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return null;
    throw error;
  }
}

function whyNotPlain(file: string, stat: fs.Stats): string | null {
  if (!stat.isFile()) return file + " is not a regular file";
  if (stat.nlink <= 1) return null;
  return file + " has more than one hard link, so it is also another file's name; lahe write opens a file with one name only";
}

function whyNotIn(folder: string): string | null {
  try {
    return fs.statSync(folder).isDirectory() ? null : folder + " is not a folder";
  } catch {
    return "the folder " + folder + " does not exist; lahe write makes no folders";
  }
}

function madeHere(file: string): boolean {
  try {
    fs.closeSync(fs.openSync(file, "wx"));
    return true;
  } catch (error) {
    if (hasCode(error, "EEXIST")) return false;
    throw new Error("could not create " + file + ": " + whyOf(error), { cause: error });
  }
}

function prepared(file: string): NotesPath {
  const parent = path.dirname(file);
  const ready = (created: boolean): NotesPath => ({ state: "ready", file, folder: fs.realpathSync(parent), created });
  const refused = (why: string): NotesPath => ({ state: "refused", why });
  if (!isMarkdown(file)) return refused("lahe write takes a .md or .markdown file, got " + JSON.stringify(path.basename(file)));
  const noFolder = whyNotIn(parent);
  if (noFolder !== null) return refused(noFolder);
  const there = lookAt(file);
  if (there?.isSymbolicLink() === true) {
    return refused(file + " is a symlink; lahe write opens or creates a real file only, and never follows one");
  }
  if (there === null && madeHere(file)) return ready(true);
  const stat = there ?? lookAt(file);
  if (stat === null || stat.isSymbolicLink()) {
    return refused(file + " appeared as a symlink while lahe write was creating it; refused");
  }
  const why = whyNotPlain(file, stat);
  return why === null ? ready(false) : refused(why);
}

export function prepareNotes(target: string): NotesPath {
  try {
    return prepared(path.resolve(target));
  } catch (error) {
    return { state: "refused", why: whyOf(error) };
  }
}
