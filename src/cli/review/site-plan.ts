/*
 * read-when: Changing which folder a reviewed page's address serves.
 */

import fs from "node:fs";
import path from "node:path";
import type { WrittenArtifact } from "../../server/rendering/artifact.ts";
import { folderEntryPage } from "../../server/sites/folder-pages.ts";
import type { AddOptions } from "../add/add-options.ts";
import { classify } from "../add/target.ts";

export interface SiteAsked {
  readonly root: string;
  readonly mode: "folder" | "page-only";
  readonly entry: string;
  readonly mounts: Readonly<Record<string, string>>;
  readonly linked: readonly string[];
  readonly served: "file" | "folder" | "page";
  readonly stamp: boolean;
}

const PLAIN = { mode: "folder", mounts: {}, linked: [], stamp: true } as const;

export function folderSite(folder: string): SiteAsked {
  const entry = folderEntryPage(folder);
  if (entry === null) throw new Error("there are no pages in " + folder + " to open");
  return { ...PLAIN, root: folder, entry, served: "folder" };
}

export function fileSite(file: string): SiteAsked {
  return { ...PLAIN, root: path.dirname(file), entry: path.basename(file), served: "file" };
}

export function planSite(
  target: string,
  original: string,
  rendered: WrittenArtifact | null,
  options: Pick<AddOptions, "remove" | "origins">,
  notes: boolean
): SiteAsked | null {
  if (notes) return { ...fileSite(original), root: original, mode: "page-only", served: "page" };
  if (options.remove || options.origins.length > 0 || !fs.existsSync(target)) return null;
  const kind = classify(target);
  if (kind === "dev-server") return null;
  if (rendered !== null) {
    const mounts = Object.fromEntries(rendered.linkMounts.map((mount) => [mount.prefix, mount.dir]));
    return { ...fileSite(original), mounts, linked: rendered.linked };
  }
  return kind === "static-folder" ? folderSite(target) : fileSite(target);
}
