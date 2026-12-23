/*
 * read-when: Changing what the Library's Open does, or when it opens the wrong page or moves a review it should not.
 */

import type { NotAsked } from "../../contract/library-list.ts";
import { CATALOG_LOG } from "../../contract/library.ts";
import type { Answered, Failed } from "../http/route-types.ts";
import { whyOf } from "../store/found-file.ts";
import type { OpenBody } from "./action-bodies.ts";
import { alreadyTheirs, failed, liveAgent, logAction, logCannotTell, ownedByUser, planFrom, watchedByAnother } from "./action-parts.ts";
import type { ActionParts } from "./action-parts.ts";
import { ask } from "./hand-over.ts";
import type { DescribedReview, PlacedSite } from "./listed-parts.ts";
import type { AttachedNow } from "./requests.ts";
import { ACTION } from "./requests.ts";
import type { SitePlan } from "./site-plan.ts";
import type { PlanBound } from "./sites.ts";

export interface OpenedBody {
  readonly url: string | null;
  readonly request_id: string | null;
  readonly not_asked: NotAsked | null;
  readonly held_by: { readonly review: string; readonly name: string } | null;
  readonly retired: boolean;
}

type Opened = (Answered & { readonly body: OpenedBody }) | Failed;

const UNKNOWN = "unknown review";
const NOT_OWNED = "not owned by the current user, or not on disk";

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function opened(body: OpenedBody): Answered & { readonly body: OpenedBody } {
  return { status: 200, body };
}

function noAddress(error: unknown): Failed {
  return failed("PROTO_NOT_OPENABLE", "the document could not be given an address: " + whyOf(error));
}

function refusedConfirm(described: DescribedReview, body: OpenBody, agent: AttachedNow | null): Failed | null {
  return body.handoff && watchedByAnother(described, agent) && !body.confirmed ? failed("PROTO_CONFIRM_NEEDED") : null;
}

function handOver(
  parts: ActionParts,
  described: DescribedReview,
  body: OpenBody,
  agent: AttachedNow | null,
  nowMs: number
): { readonly requestId: string | null; readonly notAsked: NotAsked | null } {
  if (!body.handoff) return { requestId: null, notAsked: null };
  if (agent === null) return { requestId: null, notAsked: "no_agent" };
  if (alreadyTheirs(described, agent)) return { requestId: null, notAsked: null };
  const asked = ask(parts, ACTION.PICKUP, described, agent.session, nowMs);
  if (asked.ok) return { requestId: asked.id, notAsked: null };
  switch (asked.code) {
    case "PROTO_QUEUE_FULL":
      return { requestId: null, notAsked: "queue_full" };
    case "PROTO_REQUEST_PENDING":
      return { requestId: null, notAsked: "request_pending" };
    case "PROTO_BAD_REQUEST":
      return { requestId: null, notAsked: "no_agent" };
    case "not_written":
      parts.log("Library Open of review " + described.review + ": its hand-over could not be written down (" + asked.detail + ")", nowMs);
      return { requestId: null, notAsked: "not_written" };
  }
}

function openViaAgent(parts: ActionParts, described: DescribedReview, body: OpenBody, nowMs: number): Opened {
  if (!body.handoff) {
    return failed("PROTO_NOT_OPENABLE", "via-agent: nothing the helper served vouches for this review's document");
  }
  const agent = liveAgent(parts, nowMs);
  if (agent === null) return failed("PROTO_NO_AGENT");
  const unconfirmed = refusedConfirm(described, body, agent);
  if (unconfirmed !== null) return unconfirmed;
  const asked = ask(parts, ACTION.PICKUP, described, agent.session, nowMs);
  if (!asked.ok) {
    if (asked.code === "not_written") throw new Error(asked.detail);
    return failed(asked.code, asked.detail);
  }
  logAction(parts, CATALOG_LOG.ACTION.OPEN, described, nowMs);
  return opened({ url: null, request_id: asked.id, not_asked: null, held_by: null, retired: described.retired });
}

function answerFor(
  parts: ActionParts,
  described: DescribedReview,
  body: OpenBody,
  agent: AttachedNow | null,
  url: string | null,
  heldBy: OpenedBody["held_by"],
  nowMs: number
): Opened {
  if (url === null || url === "") return failed("PROTO_NOT_OPENABLE", "the helper is not serving pages");
  const handed = handOver(parts, described, body, agent, nowMs);
  logAction(parts, CATALOG_LOG.ACTION.OPEN, described, nowMs);
  return opened({ url, request_id: handed.requestId, not_asked: handed.notAsked, held_by: heldBy, retired: described.retired });
}

async function openSite(
  parts: ActionParts,
  described: DescribedReview,
  site: PlacedSite,
  body: OpenBody,
  nowMs: number
): Promise<Opened> {
  await nextTurn();
  const own = planFrom(site);
  if (own === null) return noAddress("no site for it");
  const holder = parts.pages.holderOf(own.file, described.review);
  const otherId = holder.known && holder.review !== described.review ? holder.review : null;
  const other = otherId === null ? null : parts.reader.describeReview(otherId, nowMs);
  await nextTurn();

  if (!ownedByUser(parts, described)) return failed("PROTO_NOT_OPENABLE", NOT_OWNED);
  const now = body.handoff ? parts.reader.describeReview(described.review, nowMs) : described;
  if (now === null) return failed("PROTO_NOT_OPENABLE", UNKNOWN);
  const agent = body.handoff ? liveAgent(parts, nowMs) : null;
  const unconfirmed = refusedConfirm(now, body, agent);
  if (unconfirmed !== null) return unconfirmed;

  const theirs = other?.site && !other.site.worktree && ownedByUser(parts, other) ? planFrom(other.site) : null;
  const plan: SitePlan = theirs ?? own;
  let bound: PlanBound;
  try {
    bound = parts.pages.bindPlan(plan);
  } catch (error) {
    parts.log("Library Open of review " + described.review + " could not name its site: " + whyOf(error), nowMs);
    return noAddress(error);
  }
  let filePath = theirs === null ? bound.urlPath : parts.pages.pathUnder(bound, own.file);
  if (filePath === null) {
    try {
      bound = parts.pages.bindPlan(own);
    } catch (error) {
      return noAddress(error);
    }
    filePath = bound.urlPath;
  }
  const url = parts.pages.addressOf(bound.name, filePath);

  let heldBy: OpenedBody["held_by"] = null;
  if (!holder.known) logCannotTell(parts, described.review, holder.why, nowMs);
  else if (otherId !== null) heldBy = { review: otherId, name: other?.display_name || otherId };
  else if (!now.retired) {
    parts.pages.stamp(described.review, nowMs);
    if (site.moved === true) parts.pages.recordMoved(described.review, { ...own, moved: true });
  }
  return answerFor(parts, now, body, agent, url, heldBy, nowMs);
}

export async function openReview(parts: ActionParts, body: OpenBody, nowMs: number): Promise<Opened> {
  const described = parts.reader.describeReview(body.review, nowMs);
  if (described === null) return failed("PROTO_NOT_OPENABLE", UNKNOWN);
  if (described.openable === "missing") return failed("PROTO_NOT_OPENABLE", "missing");
  const site = described.site;
  if (described.openable !== "yes" || site === null) return openViaAgent(parts, described, body, nowMs);
  if (!site.worktree) return openSite(parts, described, site, body, nowMs);
  const agent = body.handoff ? liveAgent(parts, nowMs) : null;
  return refusedConfirm(described, body, agent) ?? answerFor(parts, described, body, agent, site.address, null, nowMs);
}
