/*
 * read-when: Changing how an address is matched to a route.
 */

import { CATALOG_ROUTES, ROUTES, SITE_ROUTES, SUMMARY_ROUTES } from "../../contract/routes.ts";

export type LibraryRoute = (typeof CATALOG_ROUTES)[number];

export interface LibraryMatch {
  readonly route: LibraryRoute;
  readonly assetName: string | null;
}

function matchIn<Route extends { readonly method: string; readonly path: string }>(
  routes: readonly Route[],
  method: unknown,
  pathname: string
): Route | null {
  const upper = String(method).toUpperCase();
  return routes.find((entry) => entry.path === pathname && entry.method === upper) ?? null;
}

export function matchRoute(method: unknown, pathname: string): (typeof ROUTES)[number] | null {
  return matchIn<(typeof ROUTES)[number]>(ROUTES, method, pathname);
}

export function matchSiteRoute(method: unknown, pathname: string): (typeof SITE_ROUTES)[number] | null {
  return matchIn<(typeof SITE_ROUTES)[number]>(SITE_ROUTES, method, pathname);
}

export function matchSummaryRoute(method: unknown, pathname: string): (typeof SUMMARY_ROUTES)[number] | null {
  return matchIn<(typeof SUMMARY_ROUTES)[number]>(SUMMARY_ROUTES, method, pathname);
}

function beforeQuery(rawPath: unknown): string {
  const text = typeof rawPath === "string" ? rawPath : "";
  const query = text.indexOf("?");
  return query === -1 ? text : text.slice(0, query);
}

function holds(route: LibraryRoute, pathOnly: string): boolean {
  return "prefix" in route ? pathOnly.startsWith(route.path) : pathOnly === route.path;
}

export function matchCatalogRoute(method: unknown, rawPath: unknown): LibraryMatch | null {
  const pathOnly = beforeQuery(rawPath);
  const upper = String(method).toUpperCase();
  const route = CATALOG_ROUTES.find((entry) => entry.method === upper && holds(entry, pathOnly));
  if (route === undefined) return null;
  return { route, assetName: "prefix" in route ? pathOnly.slice(route.path.length) : null };
}

export function isSummaryPath(pathname: string): boolean {
  return SUMMARY_ROUTES.some((entry) => entry.path === pathname);
}

export function isCatalogPath(rawPath: unknown): boolean {
  const pathOnly = beforeQuery(rawPath);
  return CATALOG_ROUTES.some((entry) => holds(entry, pathOnly));
}
