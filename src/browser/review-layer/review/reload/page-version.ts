/*
 * read-when: A rebuilt page does not reload, or reloads twice.
 */

import { DRAWN_FROM_NAME } from "../../../../contract/markers.ts";
import { storedObject, tabStorageOf } from "./tab-memory.ts";
import type { TabWindow } from "./tab-memory.ts";

const RELOADED_FROM_KEY = "lahe:reloaded-from";

export interface VersionPage extends TabWindow {
  readonly document?: { querySelector(selector: string): { getAttribute(name: string): string | null } | null } | undefined;
  readonly performance?:
    | { readonly timeOrigin?: number | undefined; getEntriesByType(type: string): readonly unknown[] }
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

function reloadedFrom(win: VersionPage | null): string | null {
  if (!win) return null;
  try {
    const saved = storedObject(tabStorageOf(win)?.getItem(RELOADED_FROM_KEY) ?? "");
    const version = saved?.["version"];
    return saved?.["path"] === win.location?.pathname && typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

export function createPageVersion(win: VersionPage | null): PageVersion {
  const drawn = drawnFrom(win);
  const left = reloadedFrom(win);
  const askedAt = win?.performance?.timeOrigin;
  let current = drawn && drawn !== left ? drawn : null;

  function alreadyBehind(fileTime: string): boolean {
    return !drawn && fileTime !== left && askedAt !== undefined && Date.parse(fileTime) > askedAt;
  }

  return {
    current: () => current,
    see(fileTime) {
      if (typeof fileTime !== "string" || fileTime === "" || fileTime === current) return "same";
      const first = current === null;
      current = fileTime;
      return first && !alreadyBehind(fileTime) ? "first" : "newer";
    },
    leaving() {
      const version = drawn || current;
      if (!win || !version) return;
      try {
        tabStorageOf(win)?.setItem(RELOADED_FROM_KEY, JSON.stringify({ path: win.location?.pathname, version }));
      } catch {
        return;
      }
    }
  };
}
