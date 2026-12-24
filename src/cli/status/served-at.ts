/*
 * read-when: Changing the address or the served line lahe status prints for a review.
 */

import fs from "node:fs";
import path from "node:path";
import type { JsonObject } from "../../contract/json-object.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import { createCatalogSites } from "../../server/library/sites.ts";
import type { LibrarySites } from "../../server/library/sites.ts";
import { isMarkdown } from "../../server/rendering/markdown-source.ts";
import { folderEntryPage } from "../../server/sites/folder-pages.ts";
import { isStaticPage } from "../../server/sites/heal.ts";
import { createSites } from "../../server/sites/sites.ts";

export type ServedAt =
  | { readonly via: "site"; readonly address: string | null }
  | { readonly via: "on_disk" | "unserved"; readonly address: null };

export function configuredPagesPort(): number {
  const given = process.env[PAGES.PORT_ENV];
  const port = given === undefined || given === "" ? PAGES.PORT : Number(given);
  return Number.isInteger(port) && port > 0 ? port : PAGES.PORT;
}

export function sitePages(dir: string, printedPort: number): LibrarySites {
  return createCatalogSites({ dir, sites: createSites({ dir, reader: true }), reviews: null, port: () => printedPort });
}

function targetsOf(meta: JsonObject): readonly string[] {
  const listed: unknown = meta["target_paths"];
  const out: unknown[] = [];
  if (Array.isArray(listed)) out.push(...listed.map((entry: unknown) => entry));
  const one = meta["target_path"];
  if (typeof one === "string" && one !== "" && !out.includes(one)) out.push(one);
  return out.filter((target) => typeof target === "string").filter((target) => target !== "");
}

function isFolder(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

export function servedAt(meta: JsonObject, session: string, pages: LibrarySites): ServedAt | null {
  const named = targetsOf(meta);
  const files = named.filter((target) => isStaticPage(target));
  const folders = named.filter((target) => !isStaticPage(target) && isFolder(target));
  if (files.length === 0 && folders.length === 0) return null;
  const source = meta["source_path"];
  const candidates = [
    ...(typeof source === "string" && isMarkdown(source) ? [{ sourcePath: source, servedPath: null }] : []),
    ...[...files, ...folders].map((target) => ({ sourcePath: null, servedPath: target }))
  ];
  for (const candidate of candidates) {
    try {
      const plan = pages.planOf({
        ...candidate,
        notes: meta["notes"] === true,
        sessionId: session,
        records: [],
        landing(folder) {
          const entry = folderEntryPage(folder);
          return entry === null ? null : path.join(folder, entry);
        }
      });
      const found = plan === null ? null : pages.siteFor(plan);
      if (plan !== null && found !== null) {
        return { via: "site", address: pages.addressOf(found.name, pages.urlPathOf(plan, found)) };
      }
    } catch {
      continue;
    }
  }
  return { via: files.length > 0 ? "on_disk" : "unserved", address: null };
}

export function servedLine(served: ServedAt | null): string | null {
  switch (served?.via) {
    case "site":
      return (
        "address   " + String(served.address) + "\n" +
        "  served: the helper serves this page and puts the script line in every response, so a rebuild that drops it never breaks the page"
      );
    case "on_disk":
      return "served: the on-disk script line only (a file:// review, or a page no address serves yet); a rebuild between one poll and the next can drop the rail until something polls again";
    case "unserved":
      return "served: nothing yet. This is a folder review, whose pages carry no script line on disk, and no address serves that folder. Run lahe review on it to give it one";
    case undefined:
      return null;
  }
}
