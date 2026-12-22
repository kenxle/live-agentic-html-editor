/*
 * read-when: A browser-layer unit test needs a storage it can count, refuse or interrupt.
 */

import type { ListableStorage } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";

export interface FakeStorage extends ListableStorage {
  readonly values: Map<string, string>;
  readonly reads: string[];
  readonly writes: string[];
  refuse: string | null;
  afterWrite: ((key: string) => void) | null;
  afterRead: ((key: string) => void) | null;
  reset: () => void;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function fakeStorage(seed: Readonly<Record<string, string>> = {}): FakeStorage {
  const values = new Map<string, string>(Object.entries(seed));
  const reads: string[] = [];
  const writes: string[] = [];
  const fake: FakeStorage = {
    values,
    reads,
    writes,
    refuse: null,
    afterWrite: null,
    afterRead: null,
    reset() {
      reads.length = 0;
      writes.length = 0;
    },
    getItem(key) {
      reads.push(key);
      const value = values.get(key) ?? null;
      fake.afterRead?.(key);
      return value;
    },
    setItem(key, value) {
      if (fake.refuse !== null && key.startsWith(fake.refuse)) throw new Error("The quota has been exceeded.");
      writes.push(key);
      values.set(key, value);
      fake.afterWrite?.(key);
    },
    removeItem(key) {
      writes.push("remove:" + key);
      values.delete(key);
    },
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null
  };
  return fake;
}

export function deniedStorage(): ListableStorage {
  const deny = (): never => {
    throw new Error("storage denied");
  };
  return { getItem: deny, setItem: deny, removeItem: deny };
}

export function parsesDuring<T>(parsed: string[], run: () => T): T {
  const real = JSON.parse;
  JSON.parse = (text: string): unknown => {
    parsed.push(text);
    const value: unknown = real(text);
    return value;
  };
  try {
    return run();
  } finally {
    JSON.parse = real;
  }
}
