/*
 * read-when: Changing what catalog.list answers, or what the Library page reads from it.
 */

import type { AGENT_LIVENESS } from "./agent-liveness.ts";

export type Openable = "yes" | "via-agent" | "missing";
export type ReviewKind = "static" | "worktree" | "dev-server" | "legacy";
export type FoldKind = "folder" | "document";
export type HandOver = "pickup" | "launch";
export type RequestState = "waiting" | "done" | "refused" | "expired";
export type ExpiryReason = "attach_changed" | "monitor_dead" | "timeout";
export type NotAsked = "no_agent" | "queue_full" | "request_pending" | "not_written";
type Presence = (typeof AGENT_LIVENESS.PRESENCE)[keyof typeof AGENT_LIVENESS.PRESENCE];

export interface ListedRequest {
  readonly id: string;
  readonly action: HandOver;
  readonly at: string;
  readonly state: RequestState;
  readonly by_name: string | null;
  readonly text: string | null;
  readonly answered_at: string | null;
  readonly reason: ExpiryReason | null;
}

export interface ListedPage {
  readonly title: string | null;
  readonly path: string | null;
  readonly source: string | null;
}

export interface ListedReview {
  readonly id: string;
  readonly title: string | null;
  readonly display_name: string | null;
  readonly file: string | null;
  readonly folder: string | null;
  readonly path_hint: string | null;
  readonly project_path: string | null;
  readonly fold_kind: FoldKind | null;
  readonly project: string | null;
  readonly last: string | null;
  readonly waiting: number;
  readonly total: number;
  readonly counts_as_of: string | null;
  readonly ended: boolean;
  readonly retired: boolean;
  readonly served_url: string | null;
  readonly openable: Openable;
  readonly kind: ReviewKind;
  readonly starred: boolean;
  readonly custom_name: string | null;
  readonly unreadable: boolean;
  readonly request: ListedRequest | null;
  readonly pages: readonly ListedPage[];
  readonly folded_from: readonly string[];
  readonly address: string | null;
  readonly moved: boolean;
}

export interface WatchingAgent {
  readonly session: string;
  readonly name: string | null;
  readonly state: Exclude<Presence, "away">;
  readonly last_active: string | null;
}

export interface AwayAgent {
  readonly session: string;
  readonly name: string | null;
  readonly last_active: string | null;
}

export interface ListedSession {
  readonly id: string;
  readonly name: string | null;
  readonly name_from_page: boolean;
  readonly custom_name: string | null;
  readonly projects: readonly string[];
  readonly watching: WatchingAgent | null;
  readonly away: AwayAgent | null;
  readonly last: string | null;
  readonly reviews: readonly ListedReview[];
}

export interface AttachedAgent {
  readonly session: string;
  readonly name: string | null;
  readonly watching: boolean;
  readonly closed: boolean;
}

export interface LibraryList {
  readonly attached: AttachedAgent | null;
  readonly notice: "PROTO_CATALOG_UNREADABLE" | null;
  readonly sessions: readonly ListedSession[];
  readonly state_dir: string | null;
  readonly launch: { readonly direct: boolean; readonly host: string | null };
}

export interface ChangedSession extends ListedSession {
  readonly gone_reviews: readonly string[];
}

export interface LibraryChanges extends Omit<LibraryList, "sessions"> {
  readonly stamp: string;
  readonly since: string;
  readonly sessions: readonly ChangedSession[];
  readonly gone: readonly string[];
}

export type LibraryListAnswer = (LibraryList & { readonly stamp: string }) | LibraryChanges;
