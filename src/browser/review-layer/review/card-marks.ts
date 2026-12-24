/*
 * read-when: Replay tells the rail something twice, or a badge or notice on a card is out of date.
 */

import { failure } from "../../../contract/failures.ts";
import type { FailureCode } from "../../../contract/failure-codes.ts";
import type { FailureDetail } from "../../../contract/failures.ts";
import type { Replaying } from "./replay-context.ts";

export interface CardBadge {
  readonly code: FailureCode;
  readonly detail: FailureDetail;
  readonly message?: string;
}

export function clearBadges(id: string, codes: readonly FailureCode[], { cards }: Replaying): void {
  const standing = cards?.cardBadges?.(id);
  for (const code of codes) {
    if (!standing || standing.some((badge) => badge.code === code)) cards?.clearCardBadge?.(id, code);
  }
}

export function hasBadge(id: string, code: FailureCode, { cards }: Replaying): boolean {
  return cards?.cardBadges?.(id).some((badge) => badge.code === code) ?? false;
}

export function setBadge(id: string, badge: CardBadge, { cards }: Replaying, isDetailNew: boolean = false): void {
  const made = failure(badge.code, badge.detail);
  const message = badge.message ?? made.message;
  const isSaid = cards?.cardBadges?.(id).some((standing) => standing.code === badge.code && standing.message === message);
  if (!isSaid || isDetailNew) cards?.setCardBadge?.(id, { ...made, message });
}
