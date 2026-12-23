/*
 * read-when: Changing what every Library action is given, who counts as another agent, or the owner check on a document's files.
 */

import { statusFor } from "../../contract/error-body.ts";
import type { FailureCode } from "../../contract/failures.ts";
import { catalogLogLine } from "../../contract/library.ts";
import type { CatalogLogAction } from "../../contract/library.ts";
import type { Failed } from "../http/route-types.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import type { Launcher } from "./launch.ts";
import type { DescribedReview, PlacedSite } from "./listed-parts.ts";
import type { AttachedNow, RequestQueue } from "./requests.ts";
import type { SitePlan } from "./site-plan.ts";
import type { LibrarySites } from "./sites.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ActionParts {
  readonly dir: string;
  readonly reader: { describeReview(reviewId: string, nowMs: number): DescribedReview | null };
  readonly queue: Pick<RequestQueue, "append" | "answer" | "readAttached">;
  readonly sessions: Pick<SessionStore, "read" | "setName">;
  readonly pages: LibrarySites;
  readonly launcher: Launcher;
  readonly log: (line: string, nowMs: number) => void;
  readonly uid: number | null;
  readonly statFile: (file: string) => { readonly uid: number };
}

export function failed(code: FailureCode, detail?: string): Failed {
  return { status: statusFor(code), error: { code, detail: detail ?? null } };
}

export function logAction(parts: ActionParts, action: CatalogLogAction, described: DescribedReview, nowMs: number): void {
  const lastMs = Date.parse(described.last);
  const age = Number.isNaN(lastMs) ? 0 : Math.max(0, Math.floor((nowMs - lastMs) / DAY_MS));
  parts.log(catalogLogLine(action, described.review, age), nowMs);
}

export function liveAgent(parts: ActionParts, nowMs: number): AttachedNow | null {
  const attached = parts.queue.readAttached(nowMs);
  return attached?.watching === true ? attached : null;
}

export function watchedByAnother(described: DescribedReview, agent: AttachedNow | null): boolean {
  return described.watching !== null && agent !== null && described.watching.session !== agent.session;
}

export function alreadyTheirs(described: DescribedReview, agent: AttachedNow | null): boolean {
  if (agent === null) return false;
  return described.session === agent.session || described.watching?.session === agent.session;
}

export function ownedByUser(parts: ActionParts, described: DescribedReview): boolean {
  const site = described.site;
  if (site === null) return false;
  const named = site.moved === true ? [site.root, site.file] : [described.path, described.served_path, site.root, site.file];
  const files = new Set(named.filter((file) => file !== null && file !== ""));
  return [...files].every((file) => {
    if (file === null) return false;
    try {
      const { uid } = parts.statFile(file);
      return parts.uid === null || uid === parts.uid;
    } catch {
      return false;
    }
  });
}

export function planFrom(site: PlacedSite): SitePlan | null {
  const { mode, root, file } = site;
  if (mode === null || root === null || file === null) return null;
  return { mode, root, file, contained: site.contained === true };
}

export function logCannotTell(parts: ActionParts, reviewId: string, why: string, nowMs: number): void {
  parts.log("Library Open of review " + reviewId + ": could not tell which review holds its file (" + why + "). Nothing was stamped", nowMs);
}
