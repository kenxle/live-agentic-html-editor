/*
 * read-when: Changing which request paths the server refuses, or what a path names under a site.
 */

import fs from "node:fs";
import path from "node:path";
import { isWithin, mountableDir } from "./home-boundary.ts";
import type { SiteEntry } from "./site-entry.ts";

export const MOUNT_ROOT = "/.lahe-source/";

export interface Place {
  readonly base: string;
  readonly prefix: string;
  readonly relative: string;
  readonly mounted: boolean;
  readonly page: boolean;
}

export type Served =
  | Pick<SiteEntry, "mode" | "mounts" | "root">
  | { readonly mode: "mounts-only"; readonly mounts: Readonly<Record<string, string>> };

export function decodePath(rawPath: unknown): string | null {
  if (typeof rawPath !== "string" || !rawPath.startsWith("/")) return null;
  if (/%2f|%5c/i.test(rawPath)) return null;
  if (rawPath.split("/").some((segment) => segment === "." || segment === "..")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  return decoded.includes("\0") || decoded.includes("\\") ? null : decoded;
}

export function mountPrefixOf(urlPath: string): string | null {
  return /^\/\.lahe-source\/[a-f0-9]+\//.exec(urlPath)?.[0] ?? null;
}

export function locate(site: Served, decoded: string, rawPath: string): Place | null {
  if (decoded.startsWith(MOUNT_ROOT)) {
    if (site.mode === "page-only" || !rawPath.startsWith(MOUNT_ROOT)) return null;
    const mount = /^(\/\.lahe-source\/[a-f0-9]+\/)(.*)$/.exec(decoded);
    const prefix = mount?.[1];
    const mountDir = prefix === undefined ? undefined : site.mounts[prefix];
    if (prefix === undefined || mountDir === undefined || !mountableDir(mountDir)) return null;
    return { base: mountDir, prefix, relative: mount?.[2] ?? "", mounted: true, page: false };
  }
  switch (site.mode) {
    case "mounts-only":
      return null;
    case "page-only": {
      const name = path.basename(site.root);
      if (decoded !== "/" + name) return null;
      return { base: path.dirname(site.root), prefix: "/", relative: name, mounted: false, page: true };
    }
    case "folder": {
      const relative = decoded.split("/").filter((segment) => segment.length > 0).join("/");
      return { base: site.root, prefix: "/", relative, mounted: false, page: false };
    }
  }
}

export function candidateOf(place: Place, decoded: string): string | null {
  let candidate = path.resolve(place.base, place.relative || "index.html");
  if (!isWithin(candidate, place.base)) return null;
  if (decoded.endsWith("/") && place.relative !== "") candidate = path.join(candidate, "index.html");
  try {
    if (fs.statSync(candidate).isDirectory()) candidate = path.join(candidate, "index.html");
  } catch {
    return candidate;
  }
  return candidate;
}

export function urlDirOf(prefix: string, base: string, file: string): string {
  const relative = path.relative(base, path.dirname(file));
  const segments = relative === "" ? [] : relative.split(path.sep).map(encodeURIComponent);
  return prefix + segments.map((segment) => segment + "/").join("");
}
