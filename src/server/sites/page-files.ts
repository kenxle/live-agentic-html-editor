/*
 * read-when: Changing which file a page address means, or which site a file is served under.
 */

import path from "node:path";
import { isPage, isWithin } from "./home-boundary.ts";
import { movedCopyOnSite } from "./gone-worktree.ts";
import { pairOf } from "./moved-page.ts";
import type { PairingReview } from "./moved-page.ts";
import { oldServersOf } from "./old-origins.ts";
import { candidateOf, decodePath, locate, MOUNT_ROOT, mountPrefixOf } from "./page-paths.ts";
import type { Place } from "./page-paths.ts";
import { markdownSourcesOf, servedRootsOf, targetsOf } from "./recorded-files.ts";
import type { NamedSite, SiteEntry } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import type { ListedSites } from "./site-index.ts";
import { activeFor, registryFor, siteNamed } from "./site-registry.ts";
import type { Registry } from "./site-registry.ts";
import { isLoopbackPortOrigin } from "../../contract/script-tag.ts";
import type { Item } from "../../contract/record.ts";
import { artifactPath } from "../rendering/markdown-source.ts";
import { realOrNull } from "../store/real-paths.ts";

export type Addressed = Pick<Item, "page_origin" | "page_path">;

export interface AddressedReview extends PairingReview {
  readonly agent_session_id?: unknown;
}

interface OnSite {
  readonly site: SiteEntry;
  readonly place: Place;
  readonly decoded: string;
  readonly candidate: string;
}

export function siteForFile(sites: ListedSites, file: string): NamedSite | null {
  const real = realOrNull(file) ?? path.resolve(file);
  const index = indexOf(sites);
  let owner: { readonly entry: NamedSite; readonly depth: number } | null = null;
  for (const entry of index.containing(real)) {
    const site = entry.site;
    if (site.mode === "page-only") {
      if (real === site.root) owner = { entry, depth: Infinity };
    } else if (owner === null || site.root.length > owner.depth) {
      owner = { entry, depth: site.root.length };
    }
  }
  return owner?.entry ?? index.mounting(real);
}

export function servesFile(dir: string, file: string): boolean {
  const registry = activeFor(dir);
  return registry !== null && siteForFile(registry.sites, file) !== null;
}

function addressedOn(registry: Registry, origin: unknown, pagePath: unknown): OnSite | null {
  const name = siteNamed(registry, origin);
  const site = name === null ? null : registry.sites.get(name);
  if (site === null || typeof pagePath !== "string") return null;
  const decoded = decodePath(pagePath);
  const place = decoded === null ? null : locate(site, decoded, pagePath);
  if (decoded === null || place === null) return null;
  const candidate = place.page ? site.root : candidateOf(place, decoded);
  return candidate === null ? null : { site, place, decoded, candidate };
}

function fileForPageIn(registry: Registry, origin: unknown, pagePath: unknown): string | null {
  const on = addressedOn(registry, origin, pagePath);
  if (on === null) return null;
  const { site, place, candidate } = on;
  const real = realOrNull(candidate);
  if (real === null) {
    const copy = place.mounted ? null : movedCopyOnSite(registry, site, candidate);
    return copy ?? candidate;
  }
  if (place.page) return site.root;
  const base = realOrNull(place.base);
  return base !== null && isWithin(real, base) ? real : null;
}

export function fileForPage(dir: string, origin: unknown, pagePath: unknown): string | null {
  const registry = activeFor(dir);
  return registry === null ? null : fileForPageIn(registry, origin, pagePath);
}

function linkedFileIn(registry: Registry, reviewId: string, pagePath: unknown): string | null {
  if (typeof pagePath !== "string" || !pagePath.startsWith(MOUNT_ROOT)) return null;
  const decoded = decodePath(pagePath);
  const prefix = decoded === null ? null : mountPrefixOf(decoded);
  if (decoded === null || prefix === null) return null;
  for (const item of indexOf(registry.sites).withPrefix(prefix)) {
    const place = locate(item.site, decoded, pagePath);
    if (place?.mounted !== true) continue;
    const candidate = candidateOf(place, decoded);
    const real = candidate === null ? null : realOrNull(candidate);
    const base = realOrNull(place.base);
    if (real === null || base === null || !isWithin(real, base) || !isPage(real)) continue;
    if (item.site.linked_files[real]?.includes(reviewId) === true) return real;
  }
  return null;
}

export function linkedFileForPage(dir: string, reviewId: string, pagePath: unknown): string | null {
  const registry = activeFor(dir);
  return registry === null ? null : linkedFileIn(registry, reviewId, pagePath);
}

function goneAtAddress(registry: Registry, origin: unknown, pagePath: unknown): string | null {
  const on = addressedOn(registry, origin, pagePath);
  if (on === null || on.place.mounted) return null;
  const { place, candidate } = on;
  const real = realOrNull(candidate);
  if (real === null) return candidate;
  if (place.page) return null;
  const base = realOrNull(place.base);
  return base !== null && isWithin(real, base) ? null : candidate;
}

function pairAtAddress(registry: Registry, review: PairingReview, origin: unknown, pagePath: unknown): string | null {
  const gone = goneAtAddress(registry, origin, pagePath);
  return gone === null ? null : pairOf(registry, review, gone);
}

export function pairedPageFor(dir: string, review: PairingReview, origin: unknown, pagePath: unknown): string | null {
  return pairAtAddress(registryFor(dir), review, origin, pagePath);
}

function artifactNamed(dir: string, session: string, source: string, pagePath: string): boolean {
  try {
    return "/" + path.basename(artifactPath(dir, session, source)) === pagePath;
  } catch {
    return false;
  }
}

function sourceOfRendered(dir: string, review: AddressedReview, sources: readonly string[], pagePath: string): string | null {
  const rendered = targetsOf(review).some((target) => /\.html?$/i.test(target) && "/" + path.basename(target) === pagePath);
  const [first] = sources;
  if (!rendered || first === undefined) return null;
  const session = typeof review.agent_session_id === "string" ? review.agent_session_id : null;
  const named = session === null ? undefined : sources.find((one) => artifactNamed(dir, session, one, pagePath));
  const chosen = named ?? first;
  return realOrNull(chosen) ?? path.resolve(chosen);
}

function onOldServer(registry: Registry, review: AddressedReview, origin: string, pagePath: string): string | null {
  const port = Number(origin.slice(origin.lastIndexOf(":") + 1));
  const decoded = decodePath(pagePath);
  if (decoded === null) return null;
  const relative = decoded.split("/").filter((segment) => segment.length > 0).join("/");
  const servers = oldServersOf(registry);
  const folders = targetsOf(review).flatMap((target) => realOrNull(path.dirname(target)) ?? []);
  const own = [...servedRootsOf(review), ...folders];
  for (const server of servers) {
    if (!server.ports.includes(port)) continue;
    const root = realOrNull(server.root) ?? server.root;
    if (!own.includes(root)) continue;
    const candidate = path.resolve(server.root, relative || "index.html");
    if (!isWithin(candidate, server.root)) continue;
    const real = realOrNull(candidate);
    if (real !== null && isWithin(real, root)) return real;
  }
  return null;
}

export function fileOfItem(dir: string, registry: Registry, review: AddressedReview, item: Addressed): string | null {
  const origin: unknown = item.page_origin;
  const pagePath: unknown = item.page_path;
  if (typeof origin !== "string" || typeof pagePath !== "string" || !pagePath.startsWith("/")) return null;
  if (pagePath.startsWith(MOUNT_ROOT)) return linkedFileIn(registry, review.id, pagePath);
  const onSite = fileForPageIn(registry, origin, pagePath);
  const real = onSite === null ? null : realOrNull(onSite);
  if (real !== null) return real;
  const paired = pairAtAddress(registry, review, origin, pagePath);
  if (paired !== null) return paired;
  if (onSite !== null) return onSite;
  if (!isLoopbackPortOrigin(origin)) return null;
  const sources = markdownSourcesOf(review);
  const source = sources.length > 0 ? sourceOfRendered(dir, review, sources, pagePath) : null;
  return source ?? onOldServer(registry, review, origin, pagePath);
}

export function linkAddressFor(dir: string, reviewId: string, file: string): { readonly name: string; readonly path: string } | null {
  const target = realOrNull(file) ?? path.resolve(file);
  for (const each of indexOf(registryFor(dir).sites).linking(target)) {
    if (each.site.linked_files[target]?.includes(reviewId) !== true) continue;
    const mounts = { ...each.site.mounts, ...(each.site.mode === "folder" ? { "/": each.site.root } : {}) };
    for (const [prefix, folder] of Object.entries(mounts)) {
      const base = realOrNull(folder) ?? path.resolve(folder);
      if (!isWithin(target, base)) continue;
      const relative = path.relative(base, target).split(path.sep).map(encodeURIComponent).join("/");
      return { name: each.name, path: prefix + relative };
    }
  }
  return null;
}
