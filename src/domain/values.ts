/*
 * read-when: A domain module reads a field a stored record may hold as anything.
 */

export function isList<T>(value: readonly T[] | null | undefined): value is readonly T[] {
  return Array.isArray(value);
}

export function listOf<T>(value: readonly T[] | null | undefined): readonly T[] {
  return isList(value) ? value : [];
}

export function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
