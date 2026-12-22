/*
 * read-when: Changing what a style's stylesheet or metadata.json may hold, or when a style is refused.
 */

import {
  DESCRIPTION_MAX,
  isHexColour,
  isStyleName,
  NAME_MAX,
  PALETTE_MAX
} from "../../contract/style-rules.ts";
import { isJsonObject } from "../../contract/json-object.ts";

const VERSION = /^[A-Za-z0-9.+-]{1,20}$/;
const BAD_CHARS_SOURCE = "[\\u0000-\\u001f\\u007f-\\u009f\\u202a-\\u202e\\u2066-\\u2069]";
const BAD_CHARS = new RegExp(BAD_CHARS_SOURCE);
const BAD_CHARS_ALL = new RegExp(BAD_CHARS_SOURCE, "g");
const FETCHING_FUNCTIONS: readonly string[] = ["image-set", "image", "cross-fade", "src", "element"];
const DATA_TYPES: readonly string[] = ["image/svg+xml", "image/png", "font/woff2"];

export const LIMITS: {
  readonly sheetBytes: number;
  readonly metadataBytes: number;
  readonly fontBytes: number;
  readonly fontCount: number;
  readonly readerBytes: number;
} = {
  sheetBytes: 1024 * 1024,
  metadataBytes: 64 * 1024,
  fontBytes: 2 * 1024 * 1024,
  fontCount: 16,
  readerBytes: 1024 * 1024
};

export const FONT_NAME: RegExp = /^[a-z0-9][a-z0-9._-]*\.woff2$/;

export interface Refusal {
  readonly ok: false;
  readonly reason: string;
  readonly missing?: true;
  readonly notAFile?: true;
}
export type Verdict = { readonly ok: true } | Refusal;

export interface StyleMetadata {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly palette: readonly string[];
}

export function clean(value: unknown): string {
  const text = String(value).replace(BAD_CHARS_ALL, "?");
  return text.length > 80 ? text.slice(0, 77) + "..." : text;
}

export function refuse(reason: string): Refusal {
  return { ok: false, reason };
}

function preprocess(text: string): string {
  return text.replace(/\r\n|\r|\f/g, "\n").replace(/\u0000/g, "\ufffd");
}

function isWhitespace(c: string | undefined): boolean {
  return c === " " || c === "\t" || c === "\n";
}

function isIdentChar(c: string | undefined): boolean {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return (
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x30 && code <= 0x39) ||
    c === "-" ||
    c === "_" ||
    code >= 0x80
  );
}

function isNonPrintable(c: string): boolean {
  const code = c.charCodeAt(0);
  return code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f;
}

function readIdent(css: string, start: number): { readonly name: string; readonly end: number } {
  let j = start;
  while (j < css.length && isIdentChar(css[j])) j += 1;
  return { name: css.slice(start, j).toLowerCase(), end: j };
}

function baseName(name: string): string {
  return /^-[a-z0-9]+-(.+)$/.exec(name)?.[1] ?? name;
}

interface CssString {
  readonly end: number;
  readonly value: string;
  readonly bad: boolean;
}

function readString(css: string, start: number): CssString {
  const quote = css[start];
  let j = start + 1;
  while (j < css.length) {
    const c = css[j];
    if (c === quote) return { end: j + 1, value: css.slice(start + 1, j), bad: false };
    if (c === "\n") return { end: j, value: css.slice(start + 1, j), bad: true };
    if (c === "\\") {
      j += 2;
      continue;
    }
    j += 1;
  }
  return { end: css.length, value: css.slice(start + 1), bad: false };
}

type CssUrl = { readonly ok: true; readonly value: string; readonly end: number } | Refusal;

function readUrl(css: string, start: number): CssUrl {
  let j = start;
  while (j < css.length && isWhitespace(css[j])) j += 1;
  if (css[j] === '"' || css[j] === "'") {
    const str = readString(css, j);
    if (str.bad) return refuse("it has a url() whose string is broken by a newline");
    let k = str.end;
    while (k < css.length && isWhitespace(css[k])) k += 1;
    if (css[k] !== ")") return refuse("it has url(" + clean(str.value) + ") with something after its string");
    return { ok: true, value: str.value, end: k + 1 };
  }
  let m = j;
  while (m < css.length) {
    const c = css.charAt(m);
    if (c === ")") return { ok: true, value: css.slice(j, m), end: m + 1 };
    if (isWhitespace(c)) {
      let after = m;
      while (after < css.length && isWhitespace(css[after])) after += 1;
      if (after >= css.length || css[after] === ")") return { ok: true, value: css.slice(j, m), end: after + 1 };
      return refuse("it has a url(" + clean(css.slice(j, m)) + " ...) with a space inside it");
    }
    if (c === "\\") return refuse("it has a url() holding a backslash escape; write the path plainly");
    if (c === '"' || c === "'" || c === "(" || isNonPrintable(c)) {
      return refuse("it has a url(" + clean(css.slice(j, m + 1)) + " ...) that a browser would read as broken");
    }
    m += 1;
  }
  return { ok: true, value: css.slice(j), end: css.length };
}

function hexValue(byte: number | undefined): number {
  if (byte === undefined) return -1;
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  return -1;
}

function percentDecodeBytes(payload: string): Buffer {
  const source = Buffer.from(payload, "utf8");
  const out = Buffer.alloc(source.length);
  let length = 0;
  for (let i = 0; i < source.length; i += 1) {
    let byte = source[i] ?? 0;
    if (byte === 0x25) {
      const high = hexValue(source[i + 1]);
      const low = hexValue(source[i + 2]);
      if (high >= 0 && low >= 0) {
        byte = high * 16 + low;
        i += 2;
      }
    }
    out[length] = byte;
    length += 1;
  }
  return out.subarray(0, length);
}

const SVG_REFUSALS: readonly (readonly [RegExp, string])[] = [
  [/href/, "href, which can load another file"],
  [/url\(/, "url(, which can load another file"],
  [/@import/, "@import, which can load another file"],
  [/&/, "an & entity, which can spell a fetch this check cannot read"],
  [/\\/, "a backslash, which can spell a fetch this check cannot read"],
  [/\bsrc\s*=/, "src=, which can load another file"],
  [/<foreignobject/, "foreignObject, which can hold HTML"],
  [/<style/, "a style element, which is CSS this check does not read"],
  [/image-set/, "image-set, which can load another file"],
  [/\bimage\s*\(/, "image(, which can load another file"],
  [/\bsrc\s*\(/, "src(, which can load another file"],
  [/<\?xml[^>]*encoding\s*=\s*["']?(?!utf-8["'\s?])/, "an XML encoding other than UTF-8"]
];

const UTF8 = new TextDecoder("utf-8", { fatal: true });

function encodingProblem(bytes: Uint8Array, label: string): string | null {
  if (bytes.length >= 2 && ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe))) {
    return label + " starts with a UTF-16 byte-order mark; a style must be UTF-8";
  }
  if (bytes.includes(0)) return label + " holds a NUL byte; a style must be UTF-8 text";
  try {
    UTF8.decode(bytes);
  } catch {
    return label + " is not valid UTF-8";
  }
  return null;
}

function checkDataUrl(value: string): Verdict {
  const comma = value.indexOf(",");
  if (comma === -1) return refuse("it has a data: url with no comma");
  const headerText = value.slice(5, comma).toLowerCase();
  const header = headerText.split(";");
  const type = (header[0] ?? "").trim();
  if (!DATA_TYPES.includes(type)) {
    return refuse(
      "it has a data: url of type " +
        clean(type === "" ? "none" : type) +
        "; only data:image/svg+xml, data:image/png and data:font/woff2 are allowed"
    );
  }
  const base64 = /;[ ]*base64[ ]*$/.test(headerText);
  for (let i = 1; i < header.length; i += 1) {
    const param = (header[i] ?? "").trim();
    if (param === "base64" && i === header.length - 1) continue;
    if (!/^charset=[a-z0-9._-]+$/.test(param)) return refuse("it has a data: url with the parameter " + clean(param));
  }
  if (type !== "image/svg+xml") return { ok: true };
  let bytes = percentDecodeBytes(value.slice(comma + 1));
  if (base64) bytes = Buffer.from(bytes.toString("latin1"), "base64");
  const problem = encodingProblem(bytes, "its data: SVG");
  if (problem !== null) return refuse(problem);
  const text = UTF8.decode(bytes).toLowerCase();
  for (const [pattern, what] of SVG_REFUSALS) {
    if (pattern.test(text)) return refuse("its data: SVG holds " + what);
  }
  return { ok: true };
}

function checkUrlValue(rawValue: string, fonts: readonly string[]): Verdict {
  const value = rawValue.replace(/[\t\r\n]/g, "").replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
  if (value.includes("\\")) return refuse("it has a url() holding a backslash escape; write the path plainly");
  const name = /^(?:\.\/)?fonts\/([^/]*)$/.exec(value)?.[1];
  if (name !== undefined) {
    if (!name.endsWith(".woff2")) return refuse("it names fonts/" + clean(name) + ", which is not a .woff2 font");
    if (!FONT_NAME.test(name)) return refuse("it names fonts/" + clean(name) + ", which is not a font name Lahe takes");
    if (!fonts.includes(name)) return refuse("it names fonts/" + clean(name) + ", which the folder lacks");
    return { ok: true };
  }
  if (/^data:/i.test(value)) return checkDataUrl(value);
  return refuse(
    "it has url(" +
      clean(value) +
      "), which reaches outside the style; a style may use only " +
      'url("./fonts/<file>.woff2") and data: images'
  );
}

export function checkStylesheet(text: string, options: { readonly fonts: readonly string[] }): Verdict {
  const fonts = options.fonts;
  const css = preprocess(text);
  let i = 0;
  while (i < css.length) {
    const c = css.charAt(i);
    if (c === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close === -1 ? css.length : close + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i = readString(css, i).end;
      continue;
    }
    if (c === "\\") {
      return refuse("it has a backslash escape outside a string, which can spell url( or @import in a way a check misses");
    }
    if (c === "@") {
      const at = readIdent(css, i + 1);
      if (baseName(at.name) === "import") return refuse("it uses @import, which loads another stylesheet");
      if (at.name === "charset") {
        let k = at.end;
        while (k < css.length && isWhitespace(css[k])) k += 1;
        const named = css[k] === '"' || css[k] === "'" ? readString(css, k) : null;
        if (named === null || named.bad || named.value.toLowerCase() !== "utf-8") {
          return refuse('it has an @charset other than "utf-8"; a style must be UTF-8');
        }
      }
      i = Math.max(at.end, i + 1);
      continue;
    }
    if (isIdentChar(c)) {
      const word = readIdent(css, i);
      if (css[word.end] === "(") {
        const fn = baseName(word.name);
        if (fn === "url") {
          const url = readUrl(css, word.end + 1);
          if (!url.ok) return url;
          const verdict = checkUrlValue(url.value, fonts);
          if (!verdict.ok) return verdict;
          i = url.end;
          continue;
        }
        if (FETCHING_FUNCTIONS.includes(fn)) {
          return refuse("it uses " + fn + "(), which can fetch a file by name and is not allowed in a style");
        }
      }
      i = word.end;
      continue;
    }
    i += 1;
  }
  return { ok: true };
}

export function checkStylesheetBytes(bytes: Uint8Array, options: { readonly fonts: readonly string[] }): Verdict {
  const problem = encodingProblem(bytes, "the sheet");
  if (problem !== null) return refuse(problem);
  return checkStylesheet(UTF8.decode(bytes), options);
}

function badStringPath(value: unknown, where: string): string | null {
  if (typeof value === "string") return BAD_CHARS.test(value) ? where : null;
  if (typeof value !== "object" || value === null) return null;
  for (const [key, child] of Object.entries(value)) {
    if (BAD_CHARS.test(key)) return where + "." + clean(key);
    const found = badStringPath(child, where + "." + key);
    if (found !== null) return found;
  }
  return null;
}

export function checkMetadata(value: unknown): { readonly ok: true; readonly metadata: StyleMetadata } | Refusal {
  if (!isJsonObject(value)) return refuse("metadata.json must hold a JSON object");
  const bad = badStringPath(value, "metadata");
  if (bad !== null) return refuse("metadata.json has a control character or a bidi override in " + bad);
  const name = value["name"];
  if (!isStyleName(name)) {
    return refuse(
      "metadata.json needs a name of letters, digits, spaces, hyphens, apostrophes and ampersands, " +
        "at most " +
        String(NAME_MAX) +
        " characters"
    );
  }
  let description = "";
  const givenDescription = value["description"];
  if (givenDescription !== undefined && givenDescription !== null) {
    if (typeof givenDescription !== "string" || givenDescription.length > DESCRIPTION_MAX) {
      return refuse("metadata.json's description must be text of at most " + String(DESCRIPTION_MAX) + " characters");
    }
    description = givenDescription;
  }
  let version = "";
  const givenVersion = value["version"];
  if (givenVersion !== undefined && givenVersion !== null) {
    if (typeof givenVersion !== "string" || !VERSION.test(givenVersion)) {
      return refuse("metadata.json's version must be at most 20 letters, digits, dots, plus signs and hyphens");
    }
    version = givenVersion;
  }
  const palette: string[] = [];
  const given: unknown = value["palette"];
  if (given !== undefined && given !== null) {
    if (!Array.isArray(given)) return refuse('metadata.json\'s palette must be a list of {"value": "#hex"}');
    const entries: readonly unknown[] = given;
    for (const [index, entry] of entries.entries()) {
      const colour = isJsonObject(entry) ? entry["value"] : undefined;
      if (!isHexColour(colour)) {
        return refuse(
          "metadata.json's palette entry " + String(index + 1) + ' is not {"value": "#hex"} with 3, 4, 6 or 8 hex digits'
        );
      }
      if (palette.length < PALETTE_MAX) palette.push(colour);
    }
  }
  return { ok: true, metadata: { name, description, version, palette } };
}
