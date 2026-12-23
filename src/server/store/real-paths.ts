/*
 * read-when: Comparing many recorded paths with one real path, where a realpath call for each is too slow.
 */

import fs from "node:fs";
import path from "node:path";

const LINKS_MAX = 40;

interface Link {
  readonly at: string;
  readonly to: string;
}

interface Node {
  readonly real: string;
  readonly links: readonly Link[];
}

const held = new Map<string, Node>();
let linksNow: Map<string, string | null> | null = null;

export function realOrNull(file: string): string | null {
  try {
    return fs.realpathSync.native(file);
  } catch {
    return null;
  }
}

function targetOf(link: string): string | null {
  if (linksNow === null) {
    linksNow = new Map();
    setImmediate(() => {
      linksNow = null;
    }).unref();
  }
  let to = linksNow.get(link);
  if (to === undefined) {
    try {
      to = fs.readlinkSync(link);
    } catch {
      to = null;
    }
    linksNow.set(link, to);
  }
  return to;
}

function current(node: Node): boolean {
  return node.links.every((link) => targetOf(link.at) === link.to);
}

function nodeOf(file: string, depth: number): Node {
  const kept = held.get(file);
  if (kept !== undefined && current(kept)) return kept;
  const node = resolve(file, depth);
  held.set(file, node);
  return node;
}

function statOfLink(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
}

function resolve(file: string, depth: number): Node {
  const above = path.dirname(file);
  if (above === file || depth > LINKS_MAX) return { real: file, links: [] };
  const parent = nodeOf(above, depth);
  const here = path.join(parent.real, path.basename(file));
  const stat = statOfLink(here);
  if (stat === null) return { real: here, links: parent.links };
  if (!stat.isSymbolicLink()) return { real: realOrNull(here) ?? here, links: parent.links };
  const to = targetOf(here);
  if (to === null) return { real: here, links: parent.links };
  const through = nodeOf(path.resolve(parent.real, to), depth + 1);
  return { real: through.real, links: [...parent.links, { at: here, to }, ...through.links] };
}

export function likely(file: string): string {
  return nodeOf(file, 0).real;
}

export function refresh(file: string): void {
  const kept = held.get(file);
  if (kept === undefined) return;
  const real = realOrNull(file);
  if (real !== null && real === kept.real) return;
  if (real === null) {
    const parent = realOrNull(path.dirname(file));
    if (parent === null || path.join(parent, path.basename(file)) === kept.real) return;
  }
  for (let one = file; one !== ""; one = path.dirname(one)) {
    held.delete(one);
    if (path.dirname(one) === one) return;
  }
}
