/*
 * read-when: Changing what the Library's list, its actions and the menu bar's summary know of one review or one row.
 */

import type { FoldKind, Openable, ReviewKind, WatchingAgent } from "../../contract/library-list.ts";
import type { SiteMode } from "../sites/site-entry.ts";
import type { OldServerRecord } from "./site-plan.ts";

export interface CountedPage {
  readonly title: string | null;
  readonly path: string | null;
  readonly count: number;
}

export interface ReviewCounts {
  readonly title: string | null;
  readonly pages: readonly CountedPage[];
  readonly waiting: number;
  readonly ready: number;
  readonly total: number;
  readonly ended: boolean;
}

export interface ReviewFacts {
  readonly id: string;
  readonly unreadable: boolean;
  readonly sessionId: string;
  readonly createdMs: number | null;
  readonly lastMs: number;
  readonly countsAsOfMs: number | null;
  readonly summary: ReviewCounts;
  readonly docPath: string | null;
  readonly sourcePath: string | null;
  readonly servedPath: string | null;
  readonly notes: boolean;
  readonly retired: boolean;
  readonly origins: readonly string[];
}

export interface PlacedSite {
  readonly mode: SiteMode | null;
  readonly root: string | null;
  readonly file: string | null;
  readonly contained?: boolean | undefined;
  readonly url_path: string;
  readonly name: string | null;
  readonly address: string | null;
  readonly worktree: boolean;
  readonly moved?: boolean | undefined;
  readonly mounts?: Readonly<Record<string, string>> | undefined;
}

export interface PlacedReview {
  readonly info: ReviewFacts;
  readonly kind: ReviewKind;
  readonly openable: Openable;
  readonly origin: string | null;
  readonly candidate: string | null;
  readonly site: PlacedSite | null;
  readonly record: OldServerRecord | null;
  readonly unreadable: boolean;
  readonly foldable: boolean;
}

export interface Unread {
  readonly count: number;
  readonly questions: number;
  readonly newest_at: string | null;
}

export interface SummaryPart extends PlacedReview {
  readonly unread: Unread;
}

export interface LibraryRow<Part extends PlacedReview = PlacedReview> {
  readonly parts: readonly Part[];
  readonly lead: Part;
  readonly foldKind?: FoldKind | undefined;
  readonly folder?: string | undefined;
  readonly title: string | null;
  readonly file: string | null;
  readonly folderName: string | null;
  readonly pathHint: string | null;
  readonly docHint: string | null;
  readonly displayName: string;
  readonly starred: boolean;
  readonly customName: string | null;
}

export interface SessionRows<Part extends PlacedReview = PlacedReview> {
  readonly id: string;
  readonly state: string;
  readonly rows: readonly LibraryRow<Part>[];
  readonly customName: string | null;
}

export interface FoldedRows<Part extends PlacedReview = PlacedReview> {
  readonly sessions: readonly SessionRows<Part>[];
  readonly notice: "PROTO_CATALOG_UNREADABLE" | null;
  readonly sessionNames: Readonly<Partial<Record<string, string>>>;
}

export interface DescribedReview {
  readonly review: string;
  readonly session: string;
  readonly display_name: string;
  readonly title: string | null;
  readonly path: string | null;
  readonly kind: ReviewKind;
  readonly openable: Openable;
  readonly candidate: string | null;
  readonly origin: string | null;
  readonly site: PlacedSite | null;
  readonly served_path: string | null;
  readonly verified_path: string | null;
  readonly watching: WatchingAgent | null;
  readonly retired: boolean;
  readonly last: string;
  readonly fold: readonly string[];
}

export interface SessionNow {
  readonly id: string;
  readonly closed: boolean;
  readonly name: string | null;
  readonly started_at: string | null;
  readonly watching: WatchingAgent | null;
  readonly key: string;
  readonly settled: boolean;
}
