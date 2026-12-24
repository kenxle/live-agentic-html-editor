/*
 * read-when: Changing how long a helper restart waits for the reviews to stop being written to.
 */

import fs from "node:fs";
import path from "node:path";
import { FILES, reviewsRoot } from "../store/state-dir.ts";

const QUIET_MS = 2000;
const QUIET_MAX_MS = 10000;
const SHORTEST_WAIT_MS = 100;
const LOGS_LOOKED_AT_AGAIN = 50;

export interface QuietOptions {
  readonly quietMs?: number | undefined;
  readonly maxMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

function reviewLogs(dir: string): string[] {
  const root = reviewsRoot(dir);
  try {
    return fs.readdirSync(root).map((name) => path.join(root, name, FILES.events));
  } catch {
    return [];
  }
}

function newestFirst(logs: readonly string[]): { readonly log: string; readonly at: number }[] {
  return logs
    .flatMap((log) => {
      try {
        return [{ log, at: Math.round(fs.statSync(log).mtimeMs) }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.at - a.at);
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
  for (let logs = reviewLogs(dir); ; ) {
    const written = newestFirst(logs);
    logs = written.slice(0, LOGS_LOOKED_AT_AGAIN).map((one) => one.log);
    const newest = written[0]?.at;
    const at = now();
    if (newest === undefined || at - newest >= quietMs) return true;
    if (at >= deadline) return false;
    await wait(Math.min(deadline - at, Math.max(SHORTEST_WAIT_MS, newest + quietMs - at)));
  }
}
