/*
 * read-when: Changing which page addresses count as a review's own, or when a page is told that its address is not registered.
 */

import { siteNameFromOrigin } from "../../contract/site-addresses.ts";
import type { Addresses } from "../sites/addresses.ts";
import { reviewAnswersOnSite } from "../sites/file-review.ts";
import type { AnsweringReview } from "../sites/file-review.ts";
import type { SiteEntry } from "../sites/site-entry.ts";
import { registryFor } from "../sites/site-registry.ts";
import type { Sites } from "../sites/sites.ts";
import type { Reviews } from "../store/reviews.ts";
import { isCatalogPath } from "./route-match.ts";

export interface AddressAnswer {
  readonly known: boolean | null;
  readonly retired: boolean;
}

export interface PageAddresses {
  siteOriginAllowed(review: string | null | undefined, origin: string): boolean;
  mayAsk(origin: string): boolean;
  readableBy(rawPath: string | undefined, origin: string | undefined): string | null;
  about(review: string, origin: string, known: boolean): AddressAnswer;
}

export function createPageAddresses(options: {
  readonly dir: string;
  readonly reviews: Pick<Reviews, "get" | "isRetired" | "originHeld">;
  readonly sites: Pick<Sites, "get">;
  readonly pagesPort: number;
  readonly addresses: Pick<Addresses, "laheNamesVerified" | "report">;
}): PageAddresses {
  const { dir, reviews, sites, pagesPort, addresses } = options;

  function siteAt(origin: string): SiteEntry | null {
    const name = siteNameFromOrigin(origin, pagesPort, addresses.laheNamesVerified());
    return name === null ? null : sites.get(name);
  }

  function answersOn(site: SiteEntry, review: AnsweringReview): boolean {
    return reviewAnswersOnSite(site, review, () => registryFor(dir));
  }

  function mayAsk(origin: string): boolean {
    if (origin === "") return false;
    return siteAt(origin) !== null || reviews.originHeld(origin);
  }

  function retiredAtItsAddress(id: string, origin: string, known: boolean): boolean {
    if (!reviews.isRetired(id)) return false;
    if (known) return true;
    const site = siteAt(origin);
    const review = reviews.get(id);
    return site !== null && review !== null && answersOn(site, { ...review, retired_at: undefined });
  }

  function cannotTell(origin: string): boolean {
    const names = addresses.report().lahe_names;
    if (!names.on || names.verified) return false;
    return siteNameFromOrigin(origin, pagesPort, true) !== null && siteNameFromOrigin(origin, pagesPort) === null;
  }

  return {
    siteOriginAllowed(id, origin) {
      const site = siteAt(origin);
      const review = site === null ? null : reviews.get(id);
      return site !== null && review !== null && answersOn(site, review);
    },
    mayAsk,
    readableBy(rawPath, origin) {
      if (origin === undefined || isCatalogPath(rawPath)) return null;
      try {
        return mayAsk(origin) ? origin : null;
      } catch {
        return null;
      }
    },
    about: (id, origin, known) => ({ known: !known && cannotTell(origin) ? null : known, retired: retiredAtItsAddress(id, origin, known) })
  };
}
