/*
 * read-when: Comments made at an old 127.0.0.1 port address are missing, or changing which old addresses count as a page's.
 */

import path from "node:path";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { ALIAS_MAX, isLoopbackPortOrigin, isPathAlias } from "../../contract/script-tag.ts";
import type { LoopbackPortOrigin, PathAlias } from "../../contract/script-tag.ts";
import { siteOrigin } from "../../contract/site-addresses.ts";
import { realOrNull } from "../store/real-paths.ts";
import { markdownSourcesOf, targetsOf } from "./recorded-files.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import { activeFor } from "./site-registry.ts";
import type { Registry } from "./site-registry.ts";
import type { PageServerRecord } from "./static-servers.ts";

export interface OldServer {
  readonly root: string;
  readonly ports: readonly number[];
  readonly at: string;
}

export interface OldSpellings {
  readonly origins: readonly LoopbackPortOrigin[];
  readonly paths: readonly PathAlias[];
}

type ByRoot = ReadonlyMap<string, readonly LoopbackPortOrigin[]>;

const serversRead = new WeakMap<readonly PageServerRecord[], readonly OldServer[]>();
const rootsRead = new WeakMap<readonly OldServer[], ByRoot>();

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536;
}

function textOf(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export function oldServersOf(registry: Registry): readonly OldServer[] {
  const records = registry.oldRecords();
  let servers = serversRead.get(records);
  if (servers === undefined) {
    servers = records.map(({ meta }) => {
      const listed = meta["ports"];
      const more: readonly unknown[] = Array.isArray(listed) ? listed : [];
      const ports = [...more, meta["port"]];
      return { root: realOrNull(meta.root) ?? meta.root, ports: ports.filter(isPort), at: textOf(meta["started_at"]) };
    });
    serversRead.set(records, servers);
  }
  return servers;
}

function originsOfRoots(registry: Registry, roots: readonly string[]): LoopbackPortOrigin[] {
  const ports: number[] = [];
  const mine = oldServersOf(registry)
    .filter((server) => roots.includes(server.root))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const port of mine.flatMap((server) => server.ports)) {
    const at = ports.indexOf(port);
    if (at !== -1) ports.splice(at, 1);
    ports.push(port);
  }
  return ports
    .reverse()
    .slice(0, ALIAS_MAX / 2)
    .flatMap((port) => ["http://" + DEFAULT_HOST + ":" + String(port), "http://localhost:" + String(port)])
    .filter(isLoopbackPortOrigin);
}

export function aliasesFor(registry: Registry, site: Pick<SiteEntry, "root">): readonly LoopbackPortOrigin[] {
  return originsOfRoots(registry, [site.root]);
}

export function oldSpellings(
  registry: Registry,
  site: Pick<SiteEntry, "root">,
  file: string | null,
  review: RecordedPaths
): OldSpellings {
  const roots = [site.root];
  const paths: PathAlias[] = [];
  const isSource = file !== null && markdownSourcesOf(review).some((one) => (realOrNull(one) ?? path.resolve(one)) === file);
  if (isSource) {
    for (const target of targetsOf(review)) {
      if (!/\.html?$/i.test(target)) continue;
      const old = "/" + path.basename(target);
      if (isPathAlias(old) && !paths.includes(old) && paths.length < ALIAS_MAX) paths.push(old);
      const folder = realOrNull(path.dirname(target));
      if (folder !== null && !roots.includes(folder)) roots.push(folder);
    }
  }
  return { origins: originsOfRoots(registry, roots), paths };
}

function originsByRoot(registry: Registry): ByRoot {
  const servers = oldServersOf(registry);
  let byRoot = rootsRead.get(servers);
  if (byRoot === undefined) {
    byRoot = new Map(servers.map((server) => [server.root, originsOfRoots(registry, [server.root])]));
    rootsRead.set(servers, byRoot);
  }
  return byRoot;
}

export function aliasMap(dir: string): Readonly<Record<string, string>> {
  const registry = activeFor(dir);
  if (registry === null) return {};
  const index = indexOf(registry.sites);
  if (index.size === 0) return {};
  const byRoot = originsByRoot(registry);
  const named = [...byRoot]
    .flatMap(([root, aliases]) => (aliases.length > 0 ? index.withRoot(root) : []))
    .sort((a, b) => a.at - b.at);
  const out: Record<string, string> = {};
  for (const item of named) {
    const origin = siteOrigin(item.name, registry.printedPort() ?? registry.pagesPort);
    for (const alias of byRoot.get(item.site.root) ?? []) out[alias] ??= origin;
  }
  return out;
}
