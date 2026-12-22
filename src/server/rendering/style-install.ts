/*
 * read-when: Changing lahe style add: what it copies, its lock, or why it answers that it could not install a style.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isStyleId, RESERVED_ID, RESERVED_NAME } from "../../contract/style-rules.ts";
import type { StyleId } from "../../contract/style-rules.ts";
import { ensureDir, ensureStylesRoot, FILE_MODE, stylesRoot } from "../store/state-dir.ts";
import { checkMetadata, checkStylesheetBytes, clean, FONT_NAME, LIMITS, refuse } from "./style-check.ts";
import type { Refusal, StyleMetadata } from "./style-check.ts";
import { checkFolder, readOnce, sortedNames } from "./style-files.ts";

const LICENCE_NAME = /^(?:licen[cs]e|copying|ofl)(?:[._-][A-Za-z0-9._-]*)?$/i;
const READER_FILES: readonly string[] = ["DESIGN.md"];
const FONT_ENDING = /\.woff2$/i;
const NO_OWNER_STALE_MS = 60 * 1000;
const OWNED_STALE_MS = 10 * 60 * 1000;

export const FOLDER_HELP: string = [
  "A style folder holds:",
  "  style.css      at most 1 MB",
  '  metadata.json  at most 64 KB, with a "name" of letters, digits, spaces, hyphens,',
  "                 apostrophes and ampersands, at most 40 characters",
  "  fonts/         optional: up to 16 .woff2 files of at most 2 MB each",
  "The folder's name is the style's id. The stylesheet may reach only its own fonts,",
  'as url("./fonts/<file>.woff2"), and data: images (svg, png) or woff2 fonts. It may',
  "not use @import, any other url(), image-set() and the like, or a backslash escape",
  "outside a string. Nothing in the folder may be a symlink."
].join("\n");

interface StyleFile {
  readonly rel: string;
  readonly bytes: Buffer;
}

export interface StyleFolder {
  readonly ok: true;
  readonly id: StyleId;
  readonly metadata: StyleMetadata;
  readonly files: readonly StyleFile[];
}

export type InstallStep = "lock-held" | "old-lock-read" | "folder-written" | "old-moved-aside";

export interface InstallOptions {
  readonly onStep?: ((step: InstallStep) => void) | undefined;
}

export type Installed = {
  readonly ok: true;
  readonly id: StyleId;
  readonly name: string;
  readonly replaced: boolean;
  readonly folder: string;
};

export function idFromFolderName(name: string): StyleId | null {
  const id = name.toLowerCase().replace(/[ _]/g, "-");
  return isStyleId(id) ? id : null;
}

function fileBytes(folder: string, name: string, limit: number, label: string): StyleFile | Refusal {
  const read = readOnce(path.join(folder, name), limit, label);
  return read.ok ? { rel: label, bytes: read.file.bytes } : read;
}

function isRefusal(value: StyleFile | Refusal): value is Refusal {
  return "ok" in value;
}

function readFonts(
  fontsDir: string,
  files: StyleFile[]
): { readonly ok: true; readonly fonts: readonly string[] } | Refusal {
  const fonts: string[] = [];
  for (const name of sortedNames(fontsDir)) {
    if (name.startsWith(".")) continue;
    const rel = "fonts/" + name;
    if (!FONT_ENDING.test(name) && LICENCE_NAME.test(name)) {
      const licence = fileBytes(fontsDir, name, LIMITS.readerBytes, rel);
      if (isRefusal(licence)) return licence;
      files.push(licence);
      continue;
    }
    if (!FONT_ENDING.test(name)) return refuse(clean(rel) + " is not a .woff2 font; a style's fonts are .woff2 files only");
    if (!FONT_NAME.test(name)) {
      return refuse(
        clean(rel) + " is not a font name Lahe takes: lowercase letters, digits, dots, hyphens and underscores, ending .woff2"
      );
    }
    fonts.push(name);
  }
  if (fonts.length > LIMITS.fontCount) {
    return refuse(
      "fonts/ holds " + String(fonts.length) + " fonts, and a style may have at most " + String(LIMITS.fontCount)
    );
  }
  for (const name of fonts) {
    const font = fileBytes(fontsDir, name, LIMITS.fontBytes, "fonts/" + name);
    if (isRefusal(font)) return font;
    files.push(font);
  }
  return { ok: true, fonts };
}

export function readStyleFolder(folder: string): StyleFolder | Refusal {
  const abs = path.resolve(folder);
  const base = path.basename(abs);
  const here = checkFolder(abs, abs);
  if (!here.ok) return here.missing === true ? refuse("there is no folder at " + clean(abs)) : here;

  const id = idFromFolderName(base);
  if (id === null) {
    return refuse(
      "the folder name " +
        clean(base) +
        " does not make a style id: use letters, digits, hyphens, " +
        "spaces or underscores, at most 40 characters, starting with a letter or digit. Rename the folder"
    );
  }
  if (id === RESERVED_ID) {
    return refuse(
      '"international" is the ' + RESERVED_NAME + ", Lahe's own house style, and cannot be installed. Rename the folder"
    );
  }

  const sheet = readOnce(path.join(abs, "style.css"), LIMITS.sheetBytes, "style.css");
  if (!sheet.ok) return sheet.missing === true ? refuse("the folder has no style.css") : sheet;
  const metaFile = readOnce(path.join(abs, "metadata.json"), LIMITS.metadataBytes, "metadata.json");
  if (!metaFile.ok) {
    return metaFile.missing === true ? refuse("the folder has no metadata.json; it needs one with at least a name") : metaFile;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(metaFile.file.bytes.toString("utf8"));
  } catch {
    return refuse("metadata.json is not valid JSON");
  }
  const meta = checkMetadata(parsed);
  if (!meta.ok) return meta;

  const files: StyleFile[] = [
    { rel: "style.css", bytes: sheet.file.bytes },
    { rel: "metadata.json", bytes: metaFile.file.bytes }
  ];
  let fonts: readonly string[] = [];
  const fontsDir = path.join(abs, "fonts");
  const fontsHere = checkFolder(fontsDir, "fonts");
  if (!fontsHere.ok && fontsHere.missing !== true) return fontsHere;
  if (fontsHere.ok) {
    const found = readFonts(fontsDir, files);
    if (!found.ok) return found;
    fonts = found.fonts;
  }

  const verdict = checkStylesheetBytes(sheet.file.bytes, { fonts });
  if (!verdict.ok) return refuse("style.css is refused: " + verdict.reason);

  for (const entry of sortedNames(abs)) {
    if (!READER_FILES.includes(entry) && !LICENCE_NAME.test(entry)) continue;
    const reader = readOnce(path.join(abs, entry), LIMITS.readerBytes, entry);
    if (!reader.ok) {
      if (reader.missing === true) continue;
      if (reader.notAFile === true && LICENCE_NAME.test(entry)) continue;
      return reader;
    }
    files.push({ rel: entry, bytes: reader.file.bytes });
  }

  return { ok: true, id, metadata: meta.metadata, files };
}

function codeOf(error: unknown): string | null {
  return error instanceof Error && "code" in error ? String(error.code) : null;
}

function errorWords(error: unknown): string {
  if (error instanceof Error) return codeOf(error) ?? error.message;
  return String(error);
}

function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return codeOf(error) !== "ESRCH";
  }
}

function stillHeld(seen: string, age: number): boolean {
  const owner = /^(\d+) \S/.exec(seen)?.[1];
  if (owner === undefined) return age <= NO_OWNER_STALE_MS;
  return age <= OWNED_STALE_MS && running(Number(owner));
}

function takeLock(lock: string, options: InstallOptions): string | null {
  const nonce = crypto.randomBytes(16).toString("hex");
  const line = String(process.pid) + " " + nonce + "\n";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lock, "wx", FILE_MODE);
      try {
        fs.writeSync(fd, line);
      } finally {
        fs.closeSync(fd);
      }
      return nonce;
    } catch (error) {
      if (codeOf(error) !== "EEXIST") throw error;
    }
    const seen = readOrNull(lock);
    let age: number;
    try {
      age = Date.now() - fs.lstatSync(lock).mtimeMs;
    } catch {
      continue;
    }
    if (seen === null || stillHeld(seen, age)) return null;
    options.onStep?.("old-lock-read");
    const aside = lock + ".stale-" + nonce;
    try {
      fs.renameSync(lock, aside);
    } catch {
      continue;
    }
    if (readOrNull(aside) !== seen) {
      try {
        fs.linkSync(aside, lock);
      } catch {
        removeQuietly(aside);
        return null;
      }
      removeQuietly(aside);
      return null;
    }
    removeQuietly(aside);
  }
  return null;
}

function releaseLock(lock: string, nonce: string): void {
  if (readOrNull(lock) !== String(process.pid) + " " + nonce + "\n") return;
  removeQuietly(lock);
}

function writeStyleFiles(folder: string, files: readonly StyleFile[]): void {
  ensureDir(folder);
  for (const file of files) {
    const target = path.join(folder, file.rel);
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, file.bytes, { mode: FILE_MODE, flag: "wx" });
  }
}

function removeQuietly(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    return;
  }
}

export function install(dir: string, folder: string, options: InstallOptions = {}): Installed | Refusal {
  const read = readStyleFolder(folder);
  if (!read.ok) return read;
  const id = read.id;
  let root: string;
  let lock: string;
  let nonce: string | null;
  try {
    root = ensureStylesRoot(dir);
    lock = path.join(stylesRoot(dir), "." + id + ".lock");
    nonce = takeLock(lock, options);
  } catch (error) {
    return refuse("could not take the install lock for " + id + " (" + errorWords(error) + ")");
  }
  if (nonce === null) return refuse("another lahe style add of " + id + " is running; try again when it finishes");
  const stamp = String(process.pid) + "-" + nonce.slice(0, 8);
  const fresh = path.join(root, "." + id + ".new-" + stamp);
  const aside = path.join(root, "." + id + ".old-" + stamp);
  const target = path.join(root, id);
  let movedAside = false;
  try {
    options.onStep?.("lock-held");
    writeStyleFiles(fresh, read.files);
    options.onStep?.("folder-written");
    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing !== undefined) {
      fs.renameSync(target, aside);
      movedAside = true;
      options.onStep?.("old-moved-aside");
    }
    fs.renameSync(fresh, target);
    if (movedAside) {
      movedAside = false;
      removeQuietly(aside);
    }
    return { ok: true, id, name: read.metadata.name, replaced: existing !== undefined, folder: target };
  } catch (error) {
    let kept = "";
    if (movedAside) {
      try {
        fs.renameSync(aside, target);
        kept = "; the earlier install is kept";
      } catch (restoreError) {
        kept = "; the earlier install could not be put back (" + errorWords(restoreError) + "), so reinstall it";
        removeQuietly(aside);
      }
    }
    removeQuietly(fresh);
    return refuse("could not install " + id + " (" + errorWords(error) + ")" + kept);
  } finally {
    releaseLock(lock, nonce);
  }
}
