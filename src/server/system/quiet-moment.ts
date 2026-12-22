/*
 * read-when: Changing how long a helper restart waits for the reviews to stop being written to.
 */

import fs from "node:fs";
import path from "node:path";
import { FILES, reviewsRoot } from "../store/state-dir.ts";

const QUIET_MS = 2000;
const QUIET_MAX_MS = 10000;
const SHORTEST_WAIT_MS = 100;

export interface QuietOptions {
  readonly quietMs?: number | undefined;
  readonly maxMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

function newestReviewWriteMs(dir: string): number | null {
  const root = reviewsRoot(dir);
  let names: string[];
  try {
    names = fs.readdirSync(root);
  } catch {
    return null;
  }
  let newest: number | null = null;
  for (const name of names) {
    try {
      const at = Math.round(fs.statSync(path.join(root, name, FILES.events)).mtimeMs);
      if (newest === null || at > newest) newest = at;
    } catch {
      continue;
    }
  }
  return newest;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function waitForQuiet(dir: string, options: QuietOptions = {}): Promise<boolean> {
  const quietMs = options.quietMs ?? QUIET_MS;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? pause;
  const deadline = now() + (options.maxMs ?? QUIET_MAX_MS);
  for (;;) {
    const newest = newestReviewWriteMs(dir);
    const at = now();
    if (newest === null || at - newest >= quietMs) return true;
    if (at >= deadline) return false;
    await wait(Math.min(deadline - at, Math.max(SHORTEST_WAIT_MS, newest + quietMs - at)));
  }
}
