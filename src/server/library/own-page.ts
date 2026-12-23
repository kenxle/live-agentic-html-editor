/*
 * read-when: Changing how a review is named, or which of its pages leads.
 */

import fs from "node:fs";
import path from "node:path";
import { cleanName } from "../sessions/session-names.ts";
import type { CountedPage, ReviewCounts } from "./listed-parts.ts";

export interface OwnPages {
  first(counts: ReviewCounts, servedPath: string | null, sourcePath: string | null): ReviewCounts;
}

type Kind = "html" | "md";

const TITLE_SCAN_BYTES = 64 * 1024;
const TITLE_MAX = 200;
const HTML_FILE = /\.html?$/i;
const MARKDOWN_FILE = /\.(md|markdown)$/i;

function fileNameOf(pagePath: string): string {
  const last = pagePath.split("?")[0]?.split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return pagePath.split("/").pop() ?? "";
  }
}

function leading(pages: readonly CountedPage[], servedPath: string | null): number {
  const target = servedPath === null ? null : path.basename(servedPath);
  const own = target === null ? -1 : pages.findIndex((page) => page.path !== null && fileNameOf(page.path) === target);
  if (own !== -1) return own;
  let most = 0;
  pages.forEach((page, i) => {
    if (page.count > (pages[most]?.count ?? 0)) most = i;
  });
  return most;
}

function titleIn(text: string, kind: Kind): string | null {
  const found = kind === "html" ? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text) : /^#[ \t]+(.+?)[ \t#]*$/m.exec(text);
  let title = found?.[1]?.replace(/\s+/g, " ").trim();
  if (title === undefined) return null;
  if (kind === "html") {
    title = title
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, "\"")
      .replace(/&#39;/g, "'");
  }
  return cleanName(title) === null ? null : title.slice(0, TITLE_MAX);
}

function head(file: string, size: number): string {
  const bytes = Buffer.alloc(Math.min(size, TITLE_SCAN_BYTES));
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, bytes, 0, bytes.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return bytes.toString("utf8");
}

export function createOwnPages(): OwnPages {
  const titles = new Map<string, { readonly key: string; readonly title: string | null }>();

  function titleOf(file: string, kind: Kind): string | null {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      return null;
    }
    if (!stat.isFile()) return null;
    const key = String(stat.mtimeMs) + "|" + String(stat.size);
    const known = titles.get(file);
    if (known?.key === key) return known.title;
    try {
      const title = titleIn(head(file, stat.size), kind);
      titles.set(file, { key, title });
      return title;
    } catch {
      return null;
    }
  }

  function fileTitle(servedPath: string | null, sourcePath: string | null): string | null {
    const candidates: (readonly [string | null, RegExp, Kind])[] = [
      [servedPath, HTML_FILE, "html"],
      [sourcePath, MARKDOWN_FILE, "md"],
      [servedPath, MARKDOWN_FILE, "md"]
    ];
    for (const [file, ending, kind] of candidates) {
      if (file === null || !ending.test(file)) continue;
      const title = titleOf(file, kind);
      if (title !== null) return title;
    }
    return null;
  }

  return {
    first(counts, servedPath, sourcePath) {
      const pages = [...counts.pages];
      const at = leading(pages, servedPath);
      if (at > 0) pages.unshift(...pages.splice(at, 1));
      const own = pages[0]?.title ?? null;
      return { ...counts, pages, title: (own !== null && own !== "" ? own : counts.title) || fileTitle(servedPath, sourcePath) };
    }
  };
}
