/*
 * read-when: Changing what the server tells lahe status about every review at once.
 */

export interface StatusReview {
  readonly id: string;
  readonly session: string;
  readonly ready: number;
  readonly drafts: number;
  readonly page_last_seen_at: string | null;
  readonly last_heal_at: string | null;
}
export interface StatusAnswer {
  readonly complete: boolean;
  readonly reviews: readonly StatusReview[];
}
