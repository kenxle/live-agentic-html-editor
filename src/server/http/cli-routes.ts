/*
 * read-when: Changing how a command binds a review to an address or retires it.
 */

import fs from "node:fs";
import { statusFor } from "../../contract/error-body.ts";
import { PAGES, siteOrigin } from "../../contract/site-addresses.ts";
import { parseBind, parseRetire } from "./request-bodies.ts";
import { badRequest } from "./route-types.ts";
import type { Failed, Handler } from "./route-types.ts";

function unknownReview(review: string): Failed {
  return { status: statusFor("PROTO_UNKNOWN_REVIEW"), error: { code: "PROTO_UNKNOWN_REVIEW", detail: review } };
}

function encodeEntry(entry: string): string {
  return entry
    .split("/")
    .filter((part) => part.length > 0)
    .map(encodeURIComponent)
    .join("/");
}

export const reviewRetire: Handler = (request, deps) => {
  const parsed = parseRetire(request.body);
  if (!parsed.ok) return badRequest(parsed.detail);
  const { review: id, session } = parsed.value;
  const review = deps.reviews.ensureKnown(id);
  if (review === null) return unknownReview(id);
  if (review.agent_session_id !== session) {
    return { status: statusFor("PROTO_NOT_OWNER"), error: { code: "PROTO_NOT_OWNER", detail: "owned by another agent session" } };
  }
  const done = deps.reviews.retire(review.id, new Date(deps.now()).toISOString());
  return { status: 200, body: { review: done.id, retired_at: done.retired_at } };
};

export const siteBind: Handler = (request, deps) => {
  const parsed = parseBind(request.body);
  if (!parsed.ok) return badRequest(parsed.detail);
  const asked = parsed.value;
  const review = deps.reviews.ensureKnown(asked.review);
  if (review === null) return unknownReview(asked.review);
  let root: string;
  try {
    root = fs.realpathSync.native(asked.root);
  } catch {
    return badRequest("the root is not there: " + asked.root);
  }
  let bound;
  try {
    bound = deps.sites.bind({ root, mode: asked.mode, entry: asked.entry, mounts: asked.mounts, containing: asked.containing });
  } catch (error) {
    return badRequest(error instanceof Error ? error.message : String(error));
  }
  if (asked.linked !== null) deps.sites.addLinked(bound.name, review.id, asked.linked);
  if (asked.stamp) {
    deps.reviews.stampServedByServer(review.id, new Date(deps.now()).toISOString());
    deps.reviews.settleFirstSource(review.id);
  }
  const port = deps.printedPort();
  const origin = port === null ? null : siteOrigin(bound.name, port);
  deps.log.serverLog("site " + bound.name + (bound.created ? " granted" : " bound") + " for review " + review.id + ": " + root);
  return {
    status: 200,
    body: {
      name: bound.name,
      origin,
      url: origin === null ? null : origin + "/" + encodeEntry(bound.entry ?? bound.site.entry),
      root: bound.site.root,
      printed_ending: PAGES.PRINTED_ENDING
    }
  };
};
