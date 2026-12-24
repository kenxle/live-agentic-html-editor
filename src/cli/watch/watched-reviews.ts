/*
 * read-when: Changing how a running monitor finds its sessions' reviews without reading every one again, or when it misses one that moved.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { createReviewOwners } from "../../server/store/review-owners.ts";
import type { Claims } from "../../server/store/review-owners.ts";
import { serviceFile } from "../status/service-list.ts";
import { reviewsOnDisk } from "../status/which-reviews.ts";
import type { OwnedReviews } from "../status/which-reviews.ts";

function claimsIn(file: JsonObject | null): Claims | null {
  const listed = file?.["reviews"];
  if (!isJsonObject(listed)) return null;
  return Object.fromEntries(
    Object.entries(listed).map(([id, held]) => {
      const owner = isJsonObject(held) ? held["agent_session_id"] : null;
      return [id, typeof owner === "string" ? { agent_session_id: owner } : {}];
    })
  );
}

export function watchedReviews(dir: string): OwnedReviews {
  const owners = createReviewOwners();
  return {
    ownedBy: (session) => Promise.resolve(owners.ownedBy(dir, session, reviewsOnDisk(dir), claimsIn(serviceFile(dir)))),
    unknown: () => owners.unread()
  };
}
