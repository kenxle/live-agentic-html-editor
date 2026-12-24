/*
 * read-when: Adding a route handler, or when a route answers wrongly or not at all.
 */

import { isSafeId } from "../../contract/safe-id.ts";
import type { CatalogRouteName, ReviewRouteName, RouteName, SiteRouteName, SummaryRouteName } from "../../contract/routes.ts";
import { reviewRetire, siteBind } from "./cli-routes.ts";
import {
  catalogAsset,
  catalogList,
  catalogOpen,
  catalogPage,
  catalogRename,
  catalogRequest,
  catalogStar,
  summaryOpen,
  summaryRead
} from "./library-routes.ts";
import { recordsRead, repliesPoll, reviewRead } from "./read-routes.ts";
import { statusAnswer } from "./status-route.ts";
import { eventsAppend, health, libraryGet, reviewEnd, windowClaim, windowRelease } from "./review-routes.ts";
import { badRequest } from "./route-types.ts";
import type { Handler, ReviewHandler } from "./route-types.ts";
import { reviewWrite } from "./write-route.ts";

function forReview(handler: ReviewHandler): Handler {
  return (request, deps) => {
    const { review } = request;
    if (review === null) throw new Error("route " + request.routeName + " was reached with no checked review");
    return handler({ ...request, review }, deps);
  };
}

export const HANDLERS: Readonly<Record<ReviewRouteName, Handler>> = {
  health,
  "events.append": forReview(eventsAppend),
  "library.get": libraryGet,
  "review.write": forReview(reviewWrite),
  "review.read": forReview(reviewRead),
  "records.read": forReview(recordsRead),
  "replies.poll": forReview(repliesPoll),
  "window.claim": forReview(windowClaim),
  "window.release": forReview(windowRelease),
  "review.end": forReview(reviewEnd)
};

export const CATALOG_HANDLERS: Readonly<Record<CatalogRouteName, Handler>> = {
  "catalog.page": catalogPage,
  "catalog.asset": catalogAsset,
  "catalog.list": catalogList,
  "catalog.open": catalogOpen,
  "catalog.star": catalogStar,
  "catalog.rename": catalogRename,
  "catalog.request": catalogRequest
};

export const SITE_HANDLERS: Readonly<Record<SiteRouteName, Handler>> = {
  "site.bind": siteBind,
  "review.retire": reviewRetire
};

export const SUMMARY_HANDLERS: Readonly<Record<SummaryRouteName, Handler>> = {
  "summary.read": summaryRead,
  "summary.open": summaryOpen,
  "status.read": async (request, deps) => {
    const session = request.query["session"] ?? null;
    if (session !== null && !isSafeId(session)) return badRequest("session must be a safe id");
    return { status: 200, body: await statusAnswer(deps, session) };
  }
};

const ALL: Readonly<Record<RouteName, Handler>> = { ...HANDLERS, ...CATALOG_HANDLERS, ...SITE_HANDLERS, ...SUMMARY_HANDLERS };

export function handlerFor(name: RouteName): Handler {
  if (!Object.hasOwn(ALL, name)) throw new Error("unknown route: " + name);
  return ALL[name];
}
