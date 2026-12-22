/*
 * read-when: Changing how a served folder or notes page gets its site name, or what happens when two folders would share one.
 */

import fs from "node:fs";
import path from "node:path";
import { isSiteLabel, PAGES } from "../../contract/site-addresses.ts";
import { homeRoot } from "./home-boundary.ts";
import { MODE } from "./site-entry.ts";
import type { SiteMode } from "./site-entry.ts";

export interface NamingOptions {
  readonly home?: string | undefined;
  readonly mode?: SiteMode | undefined;
}

export const RESERVED: readonly string[] = PAGES.RESERVED_NAMES;
export const isLabel: (value: unknown) => boolean = isSiteLabel;

export function labelFor(folder: string): string {
  const label = folder
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return label.length > PAGES.LABEL_MAX ? label.slice(0, PAGES.LABEL_MAX).replace(/-+$/, "") : label;
}

function realHome(home: string | undefined): string {
  const asked = home !== undefined && home !== "" ? home : homeRoot();
  try {
    return fs.realpathSync.native(asked);
  } catch {
    return path.resolve(asked);
  }
}

function folderLabels(root: string, options: NamingOptions): string[] {
  const folder = options.mode === MODE.PAGE_ONLY ? path.dirname(root) : root;
  const home = realHome(options.home);
  let parts: string[];
  if (folder === home) parts = [];
  else if (folder.startsWith(home + path.sep)) parts = path.relative(home, folder).split(path.sep);
  else parts = folder.split(path.sep);
  return parts.map(labelFor).filter((label) => label !== "");
}

function join(labels: readonly string[]): string {
  let kept = labels;
  while (kept.length > 1 && kept.join(".").length > PAGES.NAME_MAX) kept = kept.slice(1);
  return kept.join(".");
}

export function candidates(root: string, options: NamingOptions = {}): readonly [string, ...string[]] {
  const labels = folderLabels(root, options);
  if (labels.length === 0) return ["doc"];
  const three = join(labels.slice(-3));
  const four = join(labels.slice(-4));
  return four === three ? [three] : [three, four];
}

export function nameFor(root: string, options: NamingOptions = {}): string {
  return candidates(root, options)[0];
}

function numbered(base: string, n: number): string {
  const suffix = "-" + String(n);
  const labels = base.split(".");
  const last = labels.pop() ?? "";
  labels.push(last.slice(0, PAGES.LABEL_MAX - suffix.length).replace(/-+$/, "") + suffix);
  return join(labels);
}

export function freshName(root: string, options: NamingOptions, taken: (name: string) => boolean): string {
  const held = (name: string): boolean => RESERVED.includes(name) || taken(name);
  const tried = candidates(root, options);
  const free = tried.find((name) => !held(name));
  if (free !== undefined) return free;
  const base = tried[tried.length - 1] ?? tried[0];
  let n = 2;
  while (held(numbered(base, n))) n += 1;
  return numbered(base, n);
}
