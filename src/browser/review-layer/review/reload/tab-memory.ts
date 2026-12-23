/*
 * read-when: Keeping something in this tab for the page that replaces this one.
 */

export interface TabWindow {
  readonly sessionStorage?: unknown;
  readonly location?: { readonly href: string; readonly pathname: string; readonly hash: string } | undefined;
  readonly performance?: { getEntriesByType(type: string): readonly unknown[] } | undefined;
}

export interface TabMemory<T> {
  readonly key: string;
  has(win: TabWindow): boolean;
  save(win: TabWindow, review: string, value: T): boolean;
  take(win: TabWindow, review: string): T | null;
  forget(win: TabWindow): void;
}

export interface TabStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function isStorage(value: unknown): value is TabStorage {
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

export function tabStorageOf(win: TabWindow): TabStorage | null {
  try {
    const storage = win.sessionStorage;
    return isStorage(storage) ? storage : null;
  } catch {
    return null;
  }
}

export function storedObject(raw: string): Readonly<Record<string, unknown>> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isBackForward(win: TabWindow): boolean {
  try {
    const entry = win.performance?.getEntriesByType("navigation")[0];
    return typeof entry === "object" && entry !== null && "type" in entry && entry.type === "back_forward";
  } catch {
    return false;
  }
}

export function createTabMemory<T extends object>(spec: {
  readonly key: string;
  readonly version: number;
  readonly maxLength?: number | undefined;
  readonly parse: (stored: Readonly<Record<string, unknown>>) => T | null;
}): TabMemory<T> {
  const { key, version, maxLength, parse } = spec;

  function read(win: TabWindow): string | null {
    try {
      return tabStorageOf(win)?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  function forget(win: TabWindow): void {
    try {
      tabStorageOf(win)?.removeItem(key);
    } catch {
      return;
    }
  }

  return {
    key,
    forget,
    has: (win) => (read(win) ?? "") !== "",
    save(win, review, value) {
      const storage = tabStorageOf(win);
      const exactHref = win.location?.href;
      if (storage === null || review === "" || !exactHref) return false;
      try {
        const json = JSON.stringify({ version, exactHref, review, ...value });
        if (maxLength !== undefined && json.length > maxLength) {
          forget(win);
          return false;
        }
        storage.setItem(key, json);
        return true;
      } catch {
        return false;
      }
    },
    take(win, review) {
      const raw = read(win);
      if (raw === null) return null;
      forget(win);
      const stored = storedObject(raw);
      if (stored === null || stored["version"] !== version || stored["review"] !== review) return null;
      if (stored["exactHref"] !== win.location?.href || isBackForward(win)) return null;
      return parse(stored);
    }
  };
}
