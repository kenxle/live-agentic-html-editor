/*
 * read-when: A page load is not redirected to a file's own address, or changing which review holds a file that is not there.
 */

import path from "node:path";
import type { SafeId } from "../../contract/safe-id.ts";
import { PAGES, siteOrigin } from "../../contract/site-addresses.ts";
import { metaOf, read } from "../store/review-files.ts";
import { committedRecords, hasOwnReview, pickReview } from "./file-review.ts";
import type { PageReview } from "./file-review.ts";
import { isPage, isWithin } from "./home-boundary.ts";
import { pairOf } from "./moved-page.ts";
import { recordedFiles } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import { registryFor, siteNamed } from "./site-registry.ts";
import type { Sites } from "./sites.ts";

export interface OwnSite {
  readonly name: string;
  readonly site: SiteEntry;
  readonly url: string;
}

export interface AskedAt {
  readonly name: string;
  readonly pagePath: string;
}

export interface OwnAddresses {
  siteOf(real: string): OwnSite | null;
  reviewOn(site: SiteEntry, file: string): PageReview | null;
  hasOwnReview(real: string): boolean;
  holdsGoneFile(match: PageReview, gone: string, asked: AskedAt): boolean;
  titleOf(reviewId: SafeId, file: string): string;
  paired(gone: string): string | null;
}

export function createOwnAddresses(options: {
  readonly dir: string;
  readonly sites: Sites;
  readonly printedPort: () => number | null;
  readonly inStateDir: (file: string) => boolean;
}): OwnAddresses {
  const { dir, sites, printedPort, inStateDir } = options;

  function siteOf(real: string): OwnSite | null {
    let best: { readonly name: string; readonly root: string; readonly relative: string } | null = null;
    for (const each of indexOf(sites).containing(real)) {
      const root = each.site.root;
      const longer = best === null || root.length > best.root.length;
      if (each.site.mode === "page-only") {
        if (root === real && longer) best = { name: each.name, root: path.dirname(root), relative: path.basename(root) };
      } else if (isWithin(real, root) && real !== root && longer) {
        best = { name: each.name, root, relative: path.relative(root, real) };
      }
    }
    const site = best === null ? null : sites.get(best.name);
    if (best === null || site === null) return null;
    const origin = siteOrigin(best.name, printedPort() ?? PAGES.PORT);
    return { name: best.name, site, url: origin + "/" + best.relative.split(path.sep).map(encodeURIComponent).join("/") };
  }

  function reviewOn(site: SiteEntry, file: string): PageReview | null {
    return pickReview(dir, site, { paths: [file], real: file, mounted: false });
  }

  return {
    siteOf,
    reviewOn,
    hasOwnReview(real) {
      const held = read(dir).filter((each) => typeof each.meta.retired_at !== "string");
      return hasOwnReview(registryFor(dir), real, held);
    },
    holdsGoneFile(match, gone, asked) {
      const meta = metaOf(dir, match.review);
      if (meta === null) return false;
      if (recordedFiles(meta).some((one) => path.resolve(one) === gone)) return true;
      const registry = registryFor(dir);
      return committedRecords(dir, registry, match.review).some(
        (item) => siteNamed(registry, item.page_origin) === asked.name && item.page_path === asked.pagePath
      );
    },
    titleOf(reviewId, file) {
      const name = metaOf(dir, reviewId)?.name;
      return typeof name === "string" && name !== "" ? name : path.basename(file);
    },
    paired(gone) {
      const registry = registryFor(dir);
      for (const each of read(dir)) {
        if (typeof each.meta.retired_at === "string") continue;
        const paired = pairOf(registry, each.meta, gone);
        if (paired === null || !isPage(paired) || inStateDir(paired)) continue;
        const own = siteOf(paired);
        if (own !== null && reviewOn(own.site, paired)?.review === each.id) return own.url;
      }
      return null;
    }
  };
}
