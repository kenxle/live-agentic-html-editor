/*
 * read-when: Reading `localStorage` or `sessionStorage` in the review layer, or when Lahe fails on a browser that blocks site storage.
 */

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ListableStorage extends StoragePort {
  readonly length?: number;
  key?(index: number): string | null;
}

export type PageStorageName = "localStorage" | "sessionStorage";

export function memoryStorage(): ListableStorage {
  const held = new Map<string, string>();
  return {
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => {
      held.set(key, value);
    },
    removeItem: (key) => {
      held.delete(key);
    },
    get length() {
      return held.size;
    },
    key: (index) => [...held.keys()][index] ?? null
  };
}

function isStorage(value: unknown): value is ListableStorage {
  return (
    typeof value === "object" &&
    value !== null &&
    "getItem" in value &&
    typeof value.getItem === "function" &&
    "setItem" in value &&
    typeof value.setItem === "function" &&
    "removeItem" in value &&
    typeof value.removeItem === "function"
  );
}

export function pageStorage(name: PageStorageName): ListableStorage {
  try {
    const own: unknown = Reflect.get(globalThis, name);
    if (isStorage(own)) return own;
  } catch {
    return memoryStorage();
  }
  return memoryStorage();
}
