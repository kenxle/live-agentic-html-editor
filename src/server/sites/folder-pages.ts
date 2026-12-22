/*
 * read-when: Changing which page a reviewed folder opens at, or which of its files count as its pages.
 */

import fs from "node:fs";
import { isStaticPage } from "./heal.ts";

export function folderPages(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && isStaticPage(entry.name))
    .map((entry) => entry.name)
    .sort();
}

export function folderEntryPage(dir: string): string | null {
  const pages = folderPages(dir);
  return ["index.html", "index.htm"].find((name) => pages.includes(name)) ?? pages[0] ?? null;
}
