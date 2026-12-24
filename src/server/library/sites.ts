/*
 * read-when: Changing how the Library's Open picks a site and address for a review's document.
 */

import path from "node:path";
import { siteOrigin } from "../../contract/site-addresses.ts";
import { isMarkdown } from "../rendering/markdown-source.ts";
import { holderOfFile } from "../sites/file-review.ts";
import { movedPlaceIn } from "../sites/gone-worktree.ts";
import type { NamedSite } from "../sites/site-entry.ts";
import { indexOf } from "../sites/site-index.ts";
import type { SiteIndex } from "../sites/site-index.ts";
import { entryOver } from "../sites/site-registry.ts";
import { createSites } from "../sites/sites.ts";
import type { Sites } from "../sites/sites.ts";
import { whyOf } from "../store/found-file.ts";
import type { RecordedPath } from "../store/review-changes.ts";
import { worldOf } from "../store/review-files.ts";
import { isPageFile, movedPlanAt, planOf, urlPathUnder, within } from "./site-plan.ts";
import type { Document, MovedPlan, SitePlan } from "./site-plan.ts";

export interface StampedReviews {
  ensureKnown(id: string): unknown;
  get(id: string): unknown;
  stampServedByServer(id: string, at: string): unknown;
  recordPaths(id: string, paths: RecordedPath): unknown;
}

export interface PlanBound extends NamedSite {
  readonly created: boolean;
  readonly urlPath: string;
}

export type FoundHolder =
  | { readonly known: true; readonly review: string | null }
  | { readonly known: false; readonly why: string };

export interface LibrarySites {
  answersFrom(): { readonly sites: SiteIndex; readonly port: number | null };
  planOf(document: Document): SitePlan | null;
  movedPlanOf(file: unknown): MovedPlan | null;
  worktreeSiteFor(file: unknown): { readonly name: string; readonly urlPath: string } | null;
  siteFor(plan: SitePlan): NamedSite | null;
  urlPathOf(plan: SitePlan, found: NamedSite | null): string;
  addressOf(name: string, urlPath: string): string | null;
  pathUnder(bound: NamedSite, file: string): string | null;
  holderOf(file: string, asker: string): FoundHolder;
  bindPlan(plan: SitePlan): PlanBound;
  stamp(reviewId: string, nowMs: number): void;
  recordMoved(reviewId: string, plan: (SitePlan & { readonly moved?: boolean }) | null): void;
}

export interface LibrarySitesOptions {
  readonly dir: string;
  readonly sites: Sites;
  readonly reviews: StampedReviews | null;
  readonly port: () => number | null;
  readonly log?: ((line: string) => void) | undefined;
}

function isAbsolute(file: unknown): file is string {
  return typeof file === "string" && path.isAbsolute(file);
}

function nameOnly(root: string): string {
  return "/" + encodeURIComponent(path.basename(root));
}

export function createCatalogSites(options: LibrarySitesOptions): LibrarySites {
  const { dir, sites, reviews, port } = options;
  const moves = entryOver(dir, sites);

  function siteFor(plan: SitePlan): NamedSite | null {
    return plan.contained && plan.mode === "folder" ? sites.deepestFolderSite(plan.file) : sites.byRoot(plan.root, plan.mode);
  }

  function urlPathOf(plan: SitePlan, found: NamedSite | null): string {
    if (plan.mode === "page-only") return nameOnly(plan.root);
    return urlPathUnder(found === null ? plan.root : found.site.root, plan.file);
  }

  function held(reviewId: string): StampedReviews | null {
    if (reviews === null) return null;
    reviews.ensureKnown(reviewId);
    return Boolean(reviews.get(reviewId)) ? reviews : null;
  }

  return {
    answersFrom: () => ({ sites: indexOf(sites), port: port() }),
    planOf: (document) => planOf(dir, sites, document),
    movedPlanOf: (file) => (isAbsolute(file) ? movedPlanAt(movedPlaceIn(moves, file)) : null),
    worktreeSiteFor(docPath) {
      if (!isAbsolute(docPath)) return null;
      for (const { name, site } of indexOf(sites).containing(docPath)) {
        if (!site.worktree_root || !site.main_checkout) continue;
        const file = docPath === site.root && site.mode === "folder" ? path.join(site.root, site.entry) : docPath;
        const copy = movedPlaceIn(moves, file)?.copy;
        if (copy === undefined || !isPageFile(copy)) continue;
        return { name, urlPath: site.mode === "page-only" ? nameOnly(site.root) : urlPathUnder(site.root, file) };
      }
      return null;
    },
    siteFor,
    urlPathOf,
    addressOf(name, urlPath) {
      const bound = port();
      return bound === null ? null : siteOrigin(name, bound) + urlPath;
    },
    pathUnder(bound, file) {
      const { mode, root } = bound.site;
      return mode === "folder" && within(file, root) && file !== root ? urlPathUnder(root, file) : null;
    },
    holderOf(file, asker) {
      try {
        const world = worldOf(dir);
        world.read();
        const review = holderOfFile(dir, file)?.review ?? null;
        if (review !== null && review !== asker) return { known: true, review };
        if (world.cannotTell()) return { known: false, why: "not every review's meta.json could be read" };
        return { known: true, review };
      } catch (error) {
        return { known: false, why: whyOf(error) };
      }
    },
    bindPlan(plan) {
      const found = siteFor(plan);
      if (found !== null) return { name: found.name, site: found.site, created: false, urlPath: urlPathOf(plan, found) };
      const entry = plan.mode === "page-only" ? path.basename(plan.root) : path.relative(plan.root, plan.file).split(path.sep).join("/");
      const bound = sites.bind({ root: plan.root, mode: plan.mode, entry, containing: plan.contained });
      options.log?.("Library named site " + bound.name + " for a document it was asked to open");
      return { name: bound.name, site: bound.site, created: bound.created, urlPath: urlPathOf(plan, bound) };
    },
    stamp(reviewId, nowMs) {
      held(reviewId)?.stampServedByServer(reviewId, new Date(nowMs).toISOString());
    },
    recordMoved(reviewId, plan) {
      if (plan?.moved !== true) return;
      held(reviewId)?.recordPaths(reviewId, isMarkdown(plan.file) ? { source_path: plan.file } : { target_path: plan.file });
    }
  };
}

export function readOnly(dir: string): LibrarySites {
  return createCatalogSites({ dir, sites: createSites({ dir, reader: true }), reviews: null, port: () => null });
}
