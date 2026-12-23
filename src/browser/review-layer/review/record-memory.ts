/*
 * read-when: Replay works something out again for a record though nothing changed, or answers from before a change.
 */

export type Basis = readonly unknown[];
export interface RecordMemory<T> {
  known(id: string, basis: Basis | null): T | null;
  keep(id: string, basis: Basis | null, value: T): void;
  recall(id: string, basis: Basis | null, work: () => T): T;
  endPass(): void;
}
interface Entry<T> {
  readonly basis: Basis;
  readonly value: T;
  isUsed: boolean;
}

function isSameBasis(before: Basis, now: Basis): boolean {
  return before.length === now.length && before.every((part, at) => part === now[at]);
}

export function createRecordMemory<T>(): RecordMemory<T> {
  const entries = new Map<string, Entry<T>>();

  const entryFor = (id: string, basis: Basis | null): Entry<T> | null => {
    const entry = entries.get(id);
    if (!entry || !basis || !isSameBasis(entry.basis, basis)) return null;
    entry.isUsed = true;
    return entry;
  };
  const keep = (id: string, basis: Basis | null, value: T): void => {
    if (basis) entries.set(id, { basis, value, isUsed: true });
    else entries.delete(id);
  };

  return {
    known: (id, basis) => entryFor(id, basis)?.value ?? null,
    keep,
    recall: (id, basis, work) => {
      const entry = entryFor(id, basis);
      if (entry) return entry.value;
      const value = work();
      keep(id, basis, value);
      return value;
    },
    endPass: () => {
      for (const [id, entry] of entries) {
        if (entry.isUsed) entry.isUsed = false;
        else entries.delete(id);
      }
    }
  };
}

let recordsBefore: readonly string[] = [];

export function sameRecordsToken(wordings: readonly string[]): readonly string[] {
  if (!isSameBasis(recordsBefore, wordings)) recordsBefore = wordings;
  return recordsBefore;
}
