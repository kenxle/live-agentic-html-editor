/*
 * read-when: A rebuilt page does not reload, or reloads twice.
 */

import { DRAWN_FROM_NAME } from "../../../../contract/markers.ts";
import { storedObject, tabStorageOf } from "./tab-memory.ts";
import type { TabWindow } from "./tab-memory.ts";

const RELOADED_FROM_KEY = "lahe:reloaded-from";
const MAX_CATCH_UPS = 3;

export interface VersionPage extends TabWindow {
  readonly document?: { querySelector(selector: string): { getAttribute(name: string): string | null } | null } | undefined;
  readonly performance?:
    | { now?(): number; getEntriesByType(type: string): readonly unknown[] }
    | undefined;
}

export type VersionSeen = "same" | "first" | "newer";

export interface PageVersion {
  current(): string | null;
  see(fileTime: unknown): VersionSeen;
  leaving(): void;
}

function drawnFrom(win: VersionPage | null): string | null {
  try {
    return win?.document?.querySelector("meta[name='" + DRAWN_FROM_NAME + "']")?.getAttribute("content") ?? null;
  } catch {
    return null;
  }
}

interface LeftVersion {
  readonly version: string | null;
  readonly catchUps: number;
}

function leftVersion(win: VersionPage | null): LeftVersion {
  const none = { version: null, catchUps: 0 };
  if (!win) return none;
  try {
    const saved = storedObject(tabStorageOf(win)?.getItem(RELOADED_FROM_KEY) ?? "");
    if (saved === null || saved["path"] !== win.location?.pathname) return none;
    const version = typeof saved["version"] === "string" ? saved["version"] : null;
    return { version, catchUps: typeof saved["catchUps"] === "number" ? saved["catchUps"] : 0 };
  } catch {
    return none;
  }
}

function askedForAt(win: VersionPage | null): number | null {
  const sinceAsked = win?.performance?.now?.();
  return sinceAsked === undefined ? null : Date.now() - sinceAsked;
}

export function createPageVersion(win: VersionPage | null): PageVersion {
  const drawn = drawnFrom(win);
  const left = leftVersion(win);
  const askedAt = askedForAt(win);
  let current = drawn && drawn !== left.version ? drawn : null;
  let catchUps = 0;

  function remember(version: string): boolean {
    const storage = win ? tabStorageOf(win) : null;
    if (storage === null) return false;
    try {
      storage.setItem(RELOADED_FROM_KEY, JSON.stringify({ path: win?.location?.pathname, version, catchUps }));
      return true;
    } catch {
      return false;
    }
  }

  function builtSinceAsked(fileTime: string): boolean {
    return !drawn && askedAt !== null && Date.parse(fileTime) > askedAt;
  }

  function catchUp(fileTime: string): boolean {
    if (!builtSinceAsked(fileTime)) {
      if (left.catchUps > 0) remember(fileTime);
      return false;
    }
    if (fileTime === left.version || left.catchUps >= MAX_CATCH_UPS) return false;
    catchUps = left.catchUps + 1;
    return remember(fileTime);
  }

  return {
    current: () => current,
    see(fileTime) {
      if (typeof fileTime !== "string" || fileTime === "" || fileTime === current) return "same";
      const first = current === null;
      current = fileTime;
      return first && !catchUp(fileTime) ? "first" : "newer";
    },
    leaving() {
      const version = drawn || current;
      if (version) remember(version);
    }
  };
}
