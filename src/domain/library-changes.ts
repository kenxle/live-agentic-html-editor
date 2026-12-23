/*
 * read-when: Changing how the Library's list is put in order, or how a page brings the list it holds up to date from an answer that has only the changes.
 */

import type { ChangedSession, LibraryChanges, ListedReview, ListedSession } from "../contract/library-list.ts";

type Order = -1 | 0 | 1;

function newestFirst(a: string | null, b: string | null): Order {
  const left = a ?? "";
  const right = b ?? "";
  return left === right ? 0 : left < right ? 1 : -1;
}

export function reviewOrder(a: Pick<ListedReview, "id" | "last">, b: Pick<ListedReview, "id" | "last">): number {
  return newestFirst(a.last, b.last) || (a.id < b.id ? 1 : -1);
}

export function sessionOrder(a: Pick<ListedSession, "id" | "last">, b: Pick<ListedSession, "id" | "last">): number {
  return newestFirst(a.last, b.last) || (a.id < b.id ? -1 : 1);
}

function changedReviews(held: readonly ListedReview[], change: ChangedSession): readonly ListedReview[] {
  if (change.reviews.length === 0 && change.gone_reviews.length === 0) return held;
  const left = new Set([...change.gone_reviews, ...change.reviews.map((review) => review.id)]);
  return [...held.filter((review) => !left.has(review.id)), ...change.reviews].sort(reviewOrder);
}

function changedSession(held: ListedSession | undefined, change: ChangedSession): ListedSession {
  return {
    id: change.id,
    name: change.name,
    name_from_page: change.name_from_page,
    custom_name: change.custom_name,
    projects: change.projects,
    watching: change.watching,
    away: change.away,
    last: change.last,
    reviews: changedReviews(held?.reviews ?? [], change)
  };
}

export function applyChanges(held: readonly ListedSession[], changes: Pick<LibraryChanges, "sessions" | "gone">): readonly ListedSession[] {
  const byId = new Map(held.map((session) => [session.id, session]));
  for (const id of changes.gone) byId.delete(id);
  for (const change of changes.sessions) byId.set(change.id, changedSession(byId.get(change.id), change));
  return [...byId.values()].sort(sessionOrder);
}
