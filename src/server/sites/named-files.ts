/*
 * read-when: A linked file or image under a mount is refused, or changing which addresses a finished page is read for.
 */

import fs from "node:fs";
import path from "node:path";
import { decodeEntities } from "../rendering/entities.ts";
import { FILE_LIMIT } from "../rendering/markdown-links.ts";
import { realOrNull } from "../store/real-paths.ts";
import { isSecretPath, isWithin } from "./home-boundary.ts";
import { candidateOf, decodePath, locate, MOUNT_ROOT } from "./page-paths.ts";

export interface NamedFiles {
  readonly files: readonly string[];
  readonly over: number;
}

export interface Within {
  readonly prefix: string;
  readonly dir: string;
}

export interface ScanOptions {
  readonly limit?: number | undefined;
  readonly within?: Within | undefined;
  readonly css?: boolean | undefined;
}

interface Hit {
  readonly real: string;
  readonly path: string;
  readonly prefix: string;
}

const ATTRIBUTE = /\b(href|src|srcset|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const STYLESHEET_BYTES = 512 * 1024;
const BASE_ORIGIN = "http://lahe.invalid";

function cssAddressesIn(text: string): string[] {
  return [...text.matchAll(CSS_URL)].map((match) => {
    const [, double, single, bare, importDouble, importSingle] = match;
    return (double ?? single ?? bare ?? importDouble ?? importSingle ?? "").trim();
  });
}

export function addressesIn(html: string, css: boolean): readonly string[] {
  const links: string[] = [];
  const others: string[] = [];
  for (const match of html.matchAll(ATTRIBUTE)) {
    const [, attribute, double, single, bare] = match;
    const value = decodeEntities(double ?? single ?? bare ?? "");
    const name = attribute?.toLowerCase();
    if (name === "href") {
      links.push(value.trim());
    } else if (name === "srcset") {
      for (const candidate of value.split(",")) {
        const [url] = candidate.trim().split(/\s+/);
        if (url !== undefined && url !== "") others.push(url);
      }
    } else {
      others.push(value.trim());
    }
  }
  if (css) others.push(...cssAddressesIn(decodeEntities(html)));
  return [...links, ...others];
}

function urlOf(value: string, baseDir: string): URL | null {
  try {
    return new URL(value, BASE_ORIGIN + baseDir);
  } catch {
    return null;
  }
}

function isRegularFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function mountedFileOf(value: string, baseDir: string, mounts: Readonly<Record<string, string>>): Hit | null {
  if (value === "" || value.startsWith("#")) return null;
  const url = urlOf(value, baseDir);
  if (url?.origin !== BASE_ORIGIN) return null;
  const rawPath = url.pathname;
  if (!rawPath.startsWith(MOUNT_ROOT)) return null;
  const decoded = decodePath(rawPath);
  if (decoded === null) return null;
  const place = locate({ mode: "mounts-only", mounts }, decoded, rawPath);
  const candidate = place === null ? null : candidateOf(place, decoded);
  if (place === null || candidate === null) return null;
  const file = realOrNull(candidate);
  const base = realOrNull(place.base);
  if (file === null || base === null || !isWithin(file, base)) return null;
  if (!isRegularFile(file) || isSecretPath(file)) return null;
  return { real: file, path: rawPath, prefix: place.prefix };
}

function sheetText(file: string): string | null {
  try {
    return fs.statSync(file).size > STYLESHEET_BYTES ? null : fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function filesNamed(
  addresses: readonly string[],
  urlDir: string,
  mounts: Readonly<Record<string, string>>,
  options: ScanOptions = {}
): NamedFiles {
  const limit = options.limit ?? FILE_LIMIT;
  const files: string[] = [];
  const seen = new Set<string>();
  const sheets: Hit[] = [];
  let over = 0;
  function take(hit: Hit | null, fromSheet: boolean): void {
    if (hit === null || seen.has(hit.real)) return;
    const within = options.within;
    if (within !== undefined && (hit.prefix !== within.prefix || !isWithin(hit.real, within.dir))) return;
    seen.add(hit.real);
    if (files.length >= limit) {
      over += 1;
      return;
    }
    files.push(hit.real);
    if (options.css === true && !fromSheet && path.extname(hit.real).toLowerCase() === ".css") sheets.push(hit);
  }
  for (const value of addresses) take(mountedFileOf(value, urlDir, mounts), false);
  for (const sheet of sheets) {
    const text = sheetText(sheet.real);
    if (text === null) continue;
    const sheetDir = sheet.path.slice(0, sheet.path.lastIndexOf("/") + 1);
    for (const value of cssAddressesIn(text)) take(mountedFileOf(value, sheetDir, mounts), true);
  }
  return { files, over };
}

export function filesUnderMounts(
  html: string,
  urlDir: string,
  mounts: Readonly<Record<string, string>>,
  options: ScanOptions = {}
): NamedFiles {
  return filesNamed(addressesIn(html, options.css === true), urlDir, mounts, options);
}
