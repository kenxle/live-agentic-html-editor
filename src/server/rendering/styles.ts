/*
 * read-when: Changing which installed styles are listed or served, or how one is copied beside a written file.
 */

import fs from "node:fs";
import path from "node:path";
import { isStyleId, RESERVED_ID } from "../../contract/style-rules.ts";
import type { StyleId } from "../../contract/style-rules.ts";
import { assertNotSymlink, ensureDir, stylesRoot } from "../store/state-dir.ts";
import { placeBeside } from "./place-beside.ts";
import { checkMetadata, checkStylesheetBytes, clean, FONT_NAME, LIMITS, refuse } from "./style-check.ts";
import type { Refusal, StyleMetadata, Verdict } from "./style-check.ts";
import { checkFolder, readOnce, sortedNames } from "./style-files.ts";
import type { KeptFile } from "./style-files.ts";

export const SEGMENT = ".lahe-styles";

export type ListedStyle =
  | { readonly id: StyleId; readonly ok: true; readonly metadata: StyleMetadata }
  | { readonly id: StyleId; readonly ok: false; readonly reason: string };

export interface RefusedStyle {
  readonly id: string;
  readonly reason: string;
}

export type StyleAnswer =
  | { readonly status: 200; readonly type: string; readonly body: Buffer; readonly refused?: readonly RefusedStyle[] }
  | { readonly status: 404; readonly refused?: readonly RefusedStyle[] };

interface Kept<Result> {
  readonly file: KeptFile;
  readonly extraKey: string;
  readonly result: Result;
}

type Checked<Value> = ({ readonly ok: true; readonly bytes: Buffer } & Value) | Refusal;
type FromDisk<Value> = ({ readonly ok: true; readonly bytes: Buffer; readonly stat: fs.Stats } & Value) | Refusal;

const keptSheets = new Map<string, Kept<Checked<object>>>();
const keptFonts = new Map<string, Kept<Checked<object>>>();
const keptMetadata = new Map<string, Kept<Checked<{ readonly metadata: StyleMetadata }>>>();

interface Served {
  readonly file: string;
  readonly limit: number;
  readonly label: string;
  readonly root: string;
  readonly extraKey: string;
}

function readKept<Value>(
  kept: Map<string, Kept<Checked<Value>>>,
  served: Served,
  check: (bytes: Buffer) => Checked<Value>
): FromDisk<Value> {
  const prior = kept.get(served.file);
  const usable = prior?.extraKey === served.extraKey ? prior : undefined;
  const read = readOnce(served.file, served.limit, served.label, { servedFrom: served.root, kept: usable?.file });
  if (!read.ok) {
    kept.delete(served.file);
    return read;
  }
  let result = usable?.result;
  if (!read.unchanged || result === undefined) {
    result = check(read.file.bytes);
    kept.set(served.file, { file: read.file, extraKey: served.extraKey, result });
  }
  return result.ok ? { ...result, stat: read.file.stat } : result;
}

interface Style {
  readonly ok: true;
  readonly metadata: StyleMetadata;
  readonly sheet: Buffer;
  readonly sheetStat: fs.Stats;
  readonly fonts: readonly string[];
  readonly folder: string;
  readonly root: string;
}

function realStylesRoot(dir: string): { readonly ok: true; readonly root: string; readonly real: string } | Refusal {
  const root = stylesRoot(dir);
  const here = checkFolder(root, "the styles folder");
  if (!here.ok) return here;
  return { ok: true, root, real: fs.realpathSync(root) };
}

function absent(reason: string): Refusal {
  return { ok: false, missing: true, reason };
}

function checkedMetadata(bytes: Buffer): Checked<{ readonly metadata: StyleMetadata }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    return refuse("metadata.json is not valid JSON");
  }
  const meta = checkMetadata(parsed);
  return meta.ok ? { ok: true, metadata: meta.metadata, bytes } : meta;
}

function checkedSheet(fonts: readonly string[]): (bytes: Buffer) => Checked<object> {
  return (bytes) => {
    const verdict: Verdict = checkStylesheetBytes(bytes, { fonts });
    return verdict.ok ? { ok: true, bytes } : refuse("style.css is refused: " + verdict.reason);
  };
}

function inspect(dir: string, id: string): Style | Refusal {
  if (!isStyleId(id) || id === RESERVED_ID) return absent("not a style id");
  let root: ReturnType<typeof realStylesRoot>;
  try {
    root = realStylesRoot(dir);
  } catch {
    return refuse("the styles folder cannot be read");
  }
  if (!root.ok) return root.missing === true ? absent("no styles are installed") : root;
  const folder = path.join(root.root, id);
  const here = checkFolder(folder, "the style folder");
  if (!here.ok) return here.missing === true ? absent(id + " is not installed") : here;

  let fonts: readonly string[] = [];
  const fontsDir = path.join(folder, "fonts");
  const fontsHere = checkFolder(fontsDir, "fonts");
  if (!fontsHere.ok && fontsHere.missing !== true) return fontsHere;
  if (fontsHere.ok) {
    fonts = sortedNames(fontsDir).filter((name) => FONT_NAME.test(name));
    if (fonts.length > LIMITS.fontCount) {
      return refuse(
        "fonts/ holds " + String(fonts.length) + " fonts, and a style may have at most " + String(LIMITS.fontCount)
      );
    }
  }

  const served = { root: root.real, extraKey: "" };
  const meta = readKept(
    keptMetadata,
    { ...served, file: path.join(folder, "metadata.json"), limit: LIMITS.metadataBytes, label: "metadata.json" },
    checkedMetadata
  );
  if (!meta.ok) return meta.missing === true ? refuse("the folder has no metadata.json") : meta;

  const sheet = readKept(
    keptSheets,
    {
      ...served,
      file: path.join(folder, "style.css"),
      limit: LIMITS.sheetBytes,
      label: "style.css",
      extraKey: fonts.join("/")
    },
    checkedSheet(fonts)
  );
  if (!sheet.ok) return sheet.missing === true ? refuse("the folder has no style.css") : sheet;

  return {
    ok: true,
    metadata: meta.metadata,
    sheet: sheet.bytes,
    sheetStat: sheet.stat,
    fonts,
    folder,
    root: root.real
  };
}

function readFont(style: Style, name: string): FromDisk<object> {
  if (!style.fonts.includes(name)) return absent("no such font");
  const file = path.join(style.folder, "fonts", name);
  return readKept(
    keptFonts,
    { file, limit: LIMITS.fontBytes, label: "fonts/" + name, root: style.root, extraKey: "" },
    (bytes) => ({ ok: true, bytes })
  );
}

function sortName(entry: ListedStyle): string {
  return entry.ok ? entry.metadata.name.toLowerCase() : entry.id;
}

export function list(dir: string): ListedStyle[] {
  let names: string[];
  try {
    names = fs.readdirSync(stylesRoot(dir));
  } catch {
    return [];
  }
  const listed: ListedStyle[] = [];
  for (const id of names) {
    if (!isStyleId(id) || id === RESERVED_ID) continue;
    const style = inspect(dir, id);
    if (style.ok) listed.push({ id, ok: true, metadata: style.metadata });
    else if (style.missing !== true) listed.push({ id, ok: false, reason: style.reason });
  }
  return listed.sort((a, b) => {
    const an = sortName(a);
    const bn = sortName(b);
    if (an !== bn) return an < bn ? -1 : 1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}

export function reservedRest(pathname: string): string[] | null {
  const segments = pathname.split("/");
  const at = segments.lastIndexOf(SEGMENT);
  return at === -1 ? null : segments.slice(at + 1);
}

function answerIndex(dir: string): StyleAnswer {
  const listed = list(dir);
  const styles = listed.flatMap((entry) =>
    entry.ok
      ? [
          {
            id: entry.id,
            name: entry.metadata.name,
            description: entry.metadata.description,
            palette: entry.metadata.palette
          }
        ]
      : []
  );
  const refused = listed.flatMap((entry) => (entry.ok ? [] : [{ id: entry.id, reason: clean(entry.reason) }]));
  return {
    status: 200,
    type: "application/json; charset=utf-8",
    body: Buffer.from(JSON.stringify({ styles }), "utf8"),
    refused
  };
}

function refusedAnswer(id: string, refusal: Refusal): StyleAnswer {
  if (refusal.missing === true) return { status: 404 };
  return { status: 404, refused: [{ id, reason: clean(refusal.reason) }] };
}

export function answer(dir: string, rest: readonly string[]): StyleAnswer {
  if (rest.length === 1 && rest[0] === "index.json") return answerIndex(dir);
  const [id, second, third] = rest;
  const isSheet = rest.length === 2 && second === "style.css";
  const isFont = rest.length === 3 && second === "fonts" && third !== undefined && FONT_NAME.test(third);
  if (!isStyleId(id) || id === RESERVED_ID || (!isSheet && !isFont)) return { status: 404 };
  const style = inspect(dir, id);
  if (!style.ok) return refusedAnswer(id, style);
  if (isSheet) return { status: 200, type: "text/css; charset=utf-8", body: style.sheet };
  const font = readFont(style, third ?? "");
  if (!font.ok) return refusedAnswer(id, font);
  return { status: 200, type: "font/woff2", body: font.bytes };
}

export function linkTag(id: string): string {
  return '<link rel="stylesheet" href="./' + SEGMENT + "/" + id + '/style.css">';
}

function ensurePlainDir(target: string): string {
  assertNotSymlink(target);
  return ensureDir(target);
}

export function copyBeside(
  dir: string,
  id: string,
  targetDir: string
): { readonly copied: true } | { readonly copied: false; readonly reason: string } {
  const style = inspect(dir, id);
  if (!style.ok) return { copied: false, reason: style.reason };
  const reserved = ensurePlainDir(path.join(targetDir, SEGMENT));
  const folder = ensurePlainDir(path.join(reserved, id));
  placeBeside(path.join(folder, "style.css"), { stat: style.sheetStat, read: () => style.sheet });
  if (style.fonts.length > 0) {
    const fontsDir = ensurePlainDir(path.join(folder, "fonts"));
    for (const name of style.fonts) {
      const font = readFont(style, name);
      if (font.ok) placeBeside(path.join(fontsDir, name), { stat: font.stat, read: () => font.bytes });
    }
  }
  return { copied: true };
}
