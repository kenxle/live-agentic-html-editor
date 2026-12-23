/*
 * read-when: Changing what the reviewer or the agent is told about a lost record.
 */

import { ANCHOR_FAILURE_CODES } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import { clearBadges, setBadge } from "./card-marks.ts";
import type { Refusal } from "./record-place.ts";
import { counters } from "./replay-context.ts";
import type { Outcome, PageWatch, Replaying } from "./replay-context.ts";

export function lostReason(refusal: Refusal): string {
  if (refusal.via === "choice") return refusal.reason + ", so nothing was marked on the page";
  if (refusal.via === "stamp") return refusal.reason + ", so nothing was written or moved";
  if (refusal.reason === "ambiguous") {
    const count = String(refusal.considered);
    return "more than one place on this page matches this item (" + count + " candidates), so nothing was written or moved";
  }
  if (refusal.reason === "structure_only") {
    return "a structurally similar place is still present, but its text does not match, so nothing was written or moved";
  }
  return "this feedback could not be safely matched to the current page, so nothing was written or moved";
}

export function markLost(item: Item, refusal: Refusal, on: Replaying, { settling }: PageWatch): Outcome {
  if (settling.isSettling()) {
    counters.regionsLostDeferred += 1;
    settling.owe();
    return { kind: "lost", reason: refusal.reason, deferred: true };
  }
  counters.regionsLost += 1;
  const { region } = item;
  const code = refusal.failureCode;
  const reason = lostReason(refusal);
  if (region.lost?.code !== code || region.lost.reason !== reason) {
    item.region = { ...region, lost: { code, reason, at: new Date().toISOString() } };
    on.persist?.(item);
    clearBadges(item.id, ANCHOR_FAILURE_CODES.filter((other) => other !== code), on);
    const { considered: candidates, survivors } = refusal;
    setBadge(item.id, { code, detail: { verdict: refusal.reason, candidates, survivors } }, on);
  }
  return { kind: "lost", reason: refusal.reason, deferred: false };
}

export function clearLost(item: Item, on: Replaying): void {
  clearBadges(item.id, ANCHOR_FAILURE_CODES, on);
  if (!item.region.lost) return;
  item.region = { ...item.region, lost: null };
  counters.regionsLostCleared += 1;
  on.persist?.(item);
}
