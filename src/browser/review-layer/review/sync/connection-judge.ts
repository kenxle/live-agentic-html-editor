/*
 * read-when: Changing when the page says that it cannot reach Lahe, or why.
 */

import type { ConnectionCode } from "./connection-words.ts";
import { OUTAGE_GRACE_MS } from "./requests.ts";
import type { HealthAnswer } from "./requests.ts";

export const ADDRESS_CONFIRM_MS = 5000;
export const SLOW_ANSWER_MS = 5000;
export const LATE_TIMER_MS = 2000;

export interface Gap {
  readonly since: number;
  readonly last: "failed" | "unanswered";
  readonly healthWasUp: boolean;
  readonly unknownSince: number | null;
}

export interface JudgeFacts {
  readonly now: number;
  readonly gap: Gap;
  readonly health: HealthAnswer;
  readonly standing: ConnectionCode | null;
  readonly oldestWaiting: number | null;
  readonly lastAcceptedAt: number;
}

export interface Judgement {
  readonly gap: Gap;
  readonly raise: ConnectionCode | null;
}

function silentSince({ now, gap, health, standing, oldestWaiting, lastAcceptedAt }: JudgeFacts): number {
  const wasRefusing = gap.healthWasUp && standing !== null && standing !== "HELPER_UNREACHABLE";
  if (health.answered || !wasRefusing) return gap.since;
  return oldestWaiting === null ? now : Math.max(oldestWaiting, lastAcceptedAt);
}

export function judge(facts: JudgeFacts): Judgement {
  const { now, gap: before, health } = facts;
  const unknownSince = health.addressKnown === false ? (before.unknownSince ?? now) : null;
  const gap: Gap = { ...before, since: silentSince(facts), healthWasUp: health.answered, unknownSince };
  if (health.reviewRetired) return { gap, raise: "PROTO_REVIEW_RETIRED" };
  if (unknownSince !== null) {
    return { gap, raise: now - unknownSince >= ADDRESS_CONFIRM_MS ? "SYNC_ORIGIN_NOT_ALLOWED" : null };
  }
  const refusedAtOnce = health.answered && gap.last === "failed";
  if (refusedAtOnce && !before.healthWasUp) return { gap, raise: null };
  if (now - gap.since < OUTAGE_GRACE_MS) return { gap, raise: null };
  return { gap, raise: refusedAtOnce ? "SYNC_UNAUTHORIZED" : "HELPER_UNREACHABLE" };
}

export function codeForStatus(status: number): ConnectionCode {
  if (status === 401) return "SYNC_UNAUTHORIZED";
  return status === 403 ? "SYNC_ORIGIN_NOT_ALLOWED" : "SYNC_NOT_STORED";
}
