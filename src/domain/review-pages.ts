/*
 * read-when: Changing how review.json or the Copy text groups items by page, or which source file a page tells the agent to edit.
 */

import { FILE_ORIGIN } from "../contract/record.ts";
import type { SourceHint } from "../contract/record.ts";
import { pageIdentityKey, pageIdentityKeyFor, pageKeyFor, samePage } from "./page-identity.ts";
import type { StoredItem } from "./values.ts";

export type OriginAliases = Readonly<Partial<Record<string, string>>>;

export interface ReviewSources {
  readonly origin_aliases?: OriginAliases | null;
  readonly source_hint?: SourceHint | null;
  readonly linked_files?: Readonly<Partial<Record<string, string | null>>> | null;
  readonly moved_hints?: Readonly<Partial<Record<string, string>>> | null;
}

export interface ReviewInput extends ReviewSources {
  readonly id: string;
  readonly items: readonly StoredItem[];
  readonly generated_at?: string | null;
  readonly agent_session_id?: string | null;
  readonly started_at?: string | null;
  readonly ended_at?: string | null;
  readonly notes?: boolean;
  readonly title?: string | null;
}

export interface PageGroup {
  readonly key: string;
  readonly origin: string;
  readonly path: string;
  readonly title: string | null;
  readonly first_seq: number | null;
  readonly arrival: number;
  readonly hint: SourceHint | null;
  readonly file_origin_seen: boolean;
  readonly items: readonly StoredItem[];
}

export interface KnownSourceHint {
  readonly known: true;
  readonly path: string;
}

export type PageSource =
  | { readonly linked: true; readonly hint: KnownSourceHint | null }
  | { readonly linked: false; readonly hint: SourceHint | null };

type Building = { -readonly [Key in Exclude<keyof PageGroup, "items">]: PageGroup[Key] } & { readonly items: StoredItem[] };

export const LINKED_PAGE_PREFIX = "/.lahe-source/";

export function requireReview(review: unknown): void {
  if (!review || typeof review !== "object") throw new TypeError("expected a review object");
  if (!("id" in review) || typeof review.id !== "string" || !review.id) throw new Error("review.id is required");
  if (!("items" in review) || !Array.isArray(review.items)) {
    throw new Error("review.items must be an array; the projection groups items by page itself");
  }
}

export function knownHint(hint: SourceHint | null): boolean {
  return typeof hint === "object" && hint !== null && hint.known === true && !!hint.path;
}

function order(a: PageGroup, b: PageGroup): number {
  if (a.first_seq === b.first_seq) return a.arrival - b.arrival;
  if (a.first_seq === null) return 1;
  if (b.first_seq === null) return -1;
  return a.first_seq - b.first_seq;
}

export function pageGroups(items: readonly StoredItem[], aliases?: OriginAliases | null): PageGroup[] {
  const table = aliases && typeof aliases === "object" ? aliases : {};
  const byKey = new Map<string, Building>();
  const groups: Building[] = [];
  items.forEach((item, index) => {
    const aliased = (Object.hasOwn(table, item.page_origin) && table[item.page_origin]) || null;
    const key = aliased === null ? pageIdentityKey(item) : pageIdentityKeyFor({ origin: aliased, path: item.page_path });
    let group = byKey.get(key) ?? groups.find((other) => samePage(item, other));
    const seq = typeof item.page_seq === "number" ? item.page_seq : null;
    const hint = item.source_hint || null;
    if (group === undefined) {
      group = {
        key,
        origin: aliased ?? item.page_origin,
        path: item.page_path,
        title: item.page_title || null,
        first_seq: seq,
        arrival: index,
        hint,
        file_origin_seen: item.page_origin === FILE_ORIGIN,
        items: []
      };
      groups.push(group);
    } else {
      if (item.page_origin === FILE_ORIGIN) group.file_origin_seen = true;
      else if (group.origin === FILE_ORIGIN) {
        group.origin = aliased ?? item.page_origin;
        group.path = item.page_path;
      }
    }
    byKey.set(key, group);
    if (!group.title && item.page_title) group.title = item.page_title;
    if (hint && !knownHint(group.hint)) group.hint = hint;
    if (seq !== null && (group.first_seq === null || seq < group.first_seq)) group.first_seq = seq;
    group.items.push(item);
  });
  groups.sort(order);
  for (const group of groups) group.key = pageKeyFor(group);
  return groups;
}

export function isLinkedPage(path: unknown): boolean {
  if (typeof path !== "string") return false;
  if (path.startsWith(LINKED_PAGE_PREFIX)) return true;
  try {
    return decodeURIComponent(path).startsWith(LINKED_PAGE_PREFIX);
  } catch {
    return false;
  }
}

export function movedHint(review: Pick<ReviewSources, "moved_hints">, hint: SourceHint | null): SourceHint | null {
  const map = review.moved_hints;
  if (!map || !hint) return hint;
  const hinted = typeof hint === "object" ? hint.path : hint;
  if (typeof hinted !== "string" || !Object.hasOwn(map, hinted)) return hint;
  const moved = map[hinted];
  if (moved === undefined) return hint;
  return typeof hint === "object" ? { ...hint, path: moved } : moved;
}

export function pageSourceFor(review: ReviewSources, group: Pick<PageGroup, "path" | "hint">): PageSource {
  if (!isLinkedPage(group.path)) {
    return { linked: false, hint: movedHint(review, group.hint) || movedHint(review, review.source_hint ?? null) || null };
  }
  const table = review.linked_files;
  const file = table && Object.hasOwn(table, group.path) ? table[group.path] : null;
  return { linked: true, hint: file ? { known: true, path: file } : null };
}
