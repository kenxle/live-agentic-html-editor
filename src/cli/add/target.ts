/*
 * read-when: Changing what kind of thing lahe add or lahe review was given: a page, a folder of pages or an app.
 */

import fs from "node:fs";
import { folderPages } from "../../server/sites/folder-pages.ts";
import { isStaticPage } from "../../server/sites/heal.ts";

export const FILE_ORIGIN = "null";

const DEV_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"] as const;
const LOOPBACK = /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?$/;

export type TargetKind = "static" | "static-folder" | "dev-server";

export interface AskedOrigins {
  readonly origins: readonly string[];
  readonly note: string;
}

export function classify(target: string): TargetKind {
  if (fs.statSync(target).isDirectory()) return folderPages(target).length > 0 ? "static-folder" : "dev-server";
  return isStaticPage(target) ? "static" : "dev-server";
}

function twinOf(origin: string): string | null {
  const found = LOOPBACK.exec(origin);
  if (found === null) return null;
  const [, scheme = "", host, port = ""] = found;
  return scheme + (host === "localhost" ? "127.0.0.1" : "localhost") + port;
}

export function withLoopbackTwins(origins: readonly string[]): readonly string[] {
  const all = new Set<string>();
  for (const origin of origins) {
    all.add(origin);
    const twin = twinOf(origin);
    if (twin !== null) all.add(twin);
  }
  return [...all];
}

export function originsFor(kind: TargetKind, named: readonly string[], servedByLahe: boolean): AskedOrigins {
  if (servedByLahe) {
    return {
      origins: [FILE_ORIGIN],
      note:
        FILE_ORIGIN + " (what this command presents; the page's own address is checked against the helper's site registry)"
    };
  }
  const asked = withLoopbackTwins(named);
  if (kind === "static") {
    const origins = [FILE_ORIGIN, ...asked];
    return {
      origins,
      note:
        origins.join(", ") +
        (named.length > 0
          ? " (" + FILE_ORIGIN + " is what a page opened from disk sends; the rest were named with --origin)"
          : " (a page opened from disk sends no origin, on every browser)")
    };
  }
  if (asked.length > 0) return { origins: asked, note: asked.join(", ") };
  return {
    origins: DEV_ORIGINS,
    note:
      DEV_ORIGINS.join(", ") + " (nobody said, so these two were registered; re-run with --origin for a different one)"
  };
}
