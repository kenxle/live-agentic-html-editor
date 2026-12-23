/*
 * read-when: Changing what summary.read answers the menu bar app, or checking what an installed app reads.
 */

export interface WaitingDocument {
  readonly review: string;
  readonly title: string;
  readonly path_hint: string;
  readonly open: boolean;
  readonly questions: number;
  readonly unread: number;
  readonly newest_at: string;
}
export interface MenuRow {
  readonly review: string;
  readonly title: string;
  readonly path_hint: string;
}
export interface ConnectedSession {
  readonly session: string;
  readonly name: string;
  readonly presence: "listening" | "working";
  readonly last_heard_at: string;
  readonly review: string | null;
}
export interface Capped<T> {
  readonly more: number;
  readonly items: readonly T[];
}
export interface MenuSections {
  readonly waiting_on_you: { readonly count: number; readonly documents: readonly WaitingDocument[] };
  readonly waiting_on_agents: { readonly count: number; readonly more: number; readonly documents: readonly (MenuRow & { readonly waiting: number })[] };
  readonly open_documents: Capped<MenuRow & { readonly focused: boolean }> & { readonly count: number };
  readonly sessions: { readonly open: number; readonly connected: Capped<ConnectedSession> & { readonly count: number } };
  readonly recent: Capped<MenuRow & { readonly last: string }>;
}
export interface MenuSummary extends MenuSections {
  readonly summary_version: 1;
  readonly generated_at: string;
  readonly still_reading: boolean;
  readonly helper: { readonly version: string; readonly started_at: string; readonly always_on: boolean };
  readonly library_url: string;
}
