/*
 * read-when: A domain module reads a field a stored record may hold as anything.
 */

import type { ChoicePress } from "../contract/choice.ts";
import type { ArchivedReply, Context, FoldedReply, Item, ThreadRound } from "../contract/record.ts";

export type Stored<T> = { readonly [Key in keyof T]?: T[Key] | null | undefined };

export type StoredReply = Stored<ArchivedReply>;

type AlwaysStored = "id" | "rev" | "kind" | "state" | "page_origin" | "page_path";
export type StoredItem = Readonly<Pick<Item, AlwaysStored>> &
  Stored<Omit<Item, AlwaysStored | "context" | "choice" | "reply">> & {
    readonly context?: Stored<Context> | null | undefined;
    readonly choice?: Stored<ChoicePress> | null | undefined;
    readonly reply?: Stored<FoldedReply> | null | undefined;
  };

export type StoredRound = Pick<ThreadRound, "rev"> &
  Stored<Pick<ThreadRound, "tool">> & {
    readonly reviewer?: Stored<ThreadRound["reviewer"]> | null | undefined;
    readonly agent?: StoredReply | null | undefined;
  };

export function isList<T>(value: readonly T[] | null | undefined): value is readonly T[] {
  return Array.isArray(value);
}

export function listOf<T>(value: readonly T[] | null | undefined): readonly T[] {
  return isList(value) ? value : [];
}

export function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
