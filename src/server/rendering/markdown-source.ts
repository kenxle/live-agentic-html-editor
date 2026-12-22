/*
 * read-when: Changing how a Markdown source is read, or the artifact path and asset prefix made from its name.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { reviewArtifactsRoot } from "../store/state-dir.ts";
import { splitFrontmatter } from "./frontmatter.ts";
import type { SourceParts } from "./frontmatter.ts";
import { MARKDOWN_EXTENSIONS } from "../sites/home-boundary.ts";
import { mountPrefix } from "./markdown-links.ts";

const LEADING_MARK = /^[\u200B\u200C\u200D\u200E\u200F\uFEFF]/;

export function isMarkdown(file: string): boolean {
  return MARKDOWN_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

function symlinkRefusal(file: string, code: string): Error {
  return new Error(file + " is a symlink; a notes page is read from a real file only" + code);
}

function readRealFile(file: string): string {
  if (!fs.constants.O_NOFOLLOW && fs.lstatSync(file).isSymbolicLink()) throw symlinkRefusal(file, "");
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") throw symlinkRefusal(file, " (ELOOP)");
    throw error;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error(file + " is not a regular file");
    if (stat.nlink > 1) {
      throw new Error(file + " has more than one hard link; a notes page is read from a file with one name only");
    }
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

export function readParts(file: string, noFollow: boolean): SourceParts {
  const source = noFollow ? readRealFile(file) : fs.readFileSync(file, "utf8");
  return splitFrontmatter(source.replace(LEADING_MARK, ""));
}

export function assetPrefix(source: string): string {
  return mountPrefix(path.dirname(path.resolve(source)));
}

export function sourceFolder(source: string): string {
  const resolved = path.resolve(source);
  try {
    return path.dirname(fs.realpathSync(resolved));
  } catch {
    return path.dirname(resolved);
  }
}

export function ownMounts(prefix: string, folder: string): Record<string, string> {
  return { [prefix]: folder, [mountPrefix(folder)]: folder };
}

export function artifactPath(dir: string, sessionId: string, source: string): string {
  const resolved = path.resolve(source);
  const hash = crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 16);
  const base = path.basename(resolved, path.extname(resolved)).replace(/[^A-Za-z0-9_-]+/g, "-") || "document";
  return path.join(reviewArtifactsRoot(dir, sessionId), base + "-" + hash + ".html");
}
