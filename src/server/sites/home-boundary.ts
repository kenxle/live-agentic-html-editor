/*
 * read-when: Changing which folders and files Lahe may serve or link to, the list of secret paths, or why a link or a mount is refused.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isStaticPage } from "./heal.ts";

export const MARKDOWN_EXTENSIONS: readonly string[] = [".md", ".markdown"];

export const SECRET_PATHS: readonly string[] = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".config/gh",
  ".config/gcloud",
  ".netrc",
  ".git-credentials",
  ".npmrc",
  ".kube",
  ".docker",
  "Library/Keychains"
];

const SECRET_ROOTS_TTL_MS = 60 * 1000;

interface SecretRoots {
  readonly home: string;
  readonly at: number;
  readonly roots: readonly (string | null)[];
}

let cache: SecretRoots | null = null;

export function isPage(file: string): boolean {
  return MARKDOWN_EXTENSIONS.includes(path.extname(file).toLowerCase()) || isStaticPage(file);
}

export function isWithin(candidate: string, root: string): boolean {
  return candidate === root || candidate.startsWith(root + path.sep);
}

export function homeRoot(): string {
  const configured = process.env["LAHE_HOME_DIR"];
  const root = configured !== undefined && path.isAbsolute(configured) ? configured : os.homedir();
  try {
    return fs.realpathSync.native(root);
  } catch {
    return path.resolve(root);
  }
}

export function mountableDir(dir: unknown, home: string = homeRoot()): boolean {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return false;
  try {
    return isWithin(fs.realpathSync.native(dir), home);
  } catch {
    return false;
  }
}

function secretRoots(home: string): readonly (string | null)[] {
  const now = Date.now();
  if (cache?.home === home && now - cache.at < SECRET_ROOTS_TTL_MS) return cache.roots;
  const roots = SECRET_PATHS.map((relative) => {
    try {
      return fs.realpathSync.native(path.join(home, relative));
    } catch {
      return null;
    }
  });
  cache = { home, at: now, roots };
  return roots;
}

export function isSecretPath(real: unknown, home: string = homeRoot()): boolean {
  if (typeof real !== "string" || !path.isAbsolute(real)) return false;
  const resolved = secretRoots(home);
  return SECRET_PATHS.some((relative, index) => {
    if (isWithin(real, path.join(home, relative))) return true;
    const root = resolved[index];
    return root !== undefined && root !== null && isWithin(real, root);
  });
}
