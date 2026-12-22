/*
 * read-when: Changing when the helper stops itself, or when helpers are left running.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { CATALOG } from "../../contract/library.ts";
import type { HelperLog } from "../store/helper-log.ts";
import { readyPath, stopWhenQuietPath } from "../store/state-dir.ts";
import { readToken, stateToken } from "./state-id.ts";

export const REASON = { QUIET: "quiet", STATE_DIR_GONE: "state directory gone" } as const;
export type StopReason = (typeof REASON)[keyof typeof REASON];

const GRACE_MS = CATALOG.LIBRARY_SEEN_MS;
const SWEEP_MS = 15 * 1000;
const INTERVALS_THAT_MEAN_SLEEP = 4;
const MISSES_TO_STOP = 2;

type Naming = "yes" | "no" | "unknown";

interface Owner {
  readonly pid: number;
  readonly started_at: string;
}

export interface SelfStopOptions {
  readonly dir: string;
  readonly agentSessions: { openSessions(): readonly unknown[] };
  readonly reviews: { openWindowReviews(): readonly string[] };
  readonly catalog?: { seenAt(): string | null } | undefined;
  readonly owner: Owner;
  readonly onStop: (reason: StopReason) => void;
  readonly alwaysOn?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly graceMs?: number | undefined;
  readonly sweepMs?: number | undefined;
  readonly log?: HelperLog | undefined;
}

export interface SelfStop {
  check(): StopReason | null;
  start(): void;
  stop(): void;
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

function namesProcess(dir: string, owner: Owner): Naming {
  let raw: string;
  try {
    raw = fs.readFileSync(readyPath(dir), "utf8");
  } catch (error) {
    return codeOf(error) === "ENOENT" ? "no" : "unknown";
  }
  try {
    const ready: unknown = JSON.parse(raw);
    return isJsonObject(ready) && ready["pid"] === owner.pid && ready["started_at"] === owner.started_at ? "yes" : "no";
  } catch {
    return "unknown";
  }
}

function watchFolder(dir: string, owner: Owner): () => boolean {
  let token = stateToken(dir);
  let misses = 0;
  return () => {
    if (token === null) {
      token = stateToken(dir);
      return false;
    }
    const found = readToken(dir);
    if (found.state === "unreadable") return false;
    if (found.state === "token" && found.token === token) {
      misses = 0;
      return false;
    }
    if (found.state === "missing") {
      misses += 1;
      if (misses < MISSES_TO_STOP) return false;
    }
    const ours = namesProcess(dir, owner);
    if (ours === "yes" && found.state === "token") {
      token = found.token;
      misses = 0;
    }
    return ours === "no";
  };
}

export function createSelfStop(options: SelfStopOptions): SelfStop {
  const { dir, owner } = options;
  const clock = options.now ?? Date.now;
  const graceMs = options.graceMs ?? GRACE_MS;
  const sweepMs = options.sweepMs ?? SWEEP_MS;
  const startedAt = clock();
  let lastWindowAt = -Infinity;
  let lastCheckAt: number | null = null;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  withdrawAsk();
  const folderGone = watchFolder(dir, owner);

  function say(line: string): void {
    try {
      options.log?.helperLog(line);
    } catch {
      return;
    }
  }

  function askedAt(): number | null {
    let raw: string;
    try {
      raw = fs.readFileSync(stopWhenQuietPath(dir), "utf8");
    } catch {
      return null;
    }
    let asked = NaN;
    try {
      const parsed: unknown = JSON.parse(raw);
      const text = isJsonObject(parsed) ? parsed["asked_at"] : null;
      if (typeof text === "string") asked = Date.parse(text);
    } catch {
      return clock();
    }
    return Number.isNaN(asked) ? clock() : asked;
  }

  function withdrawAsk(): void {
    try {
      fs.unlinkSync(stopWhenQuietPath(dir));
    } catch {
      return;
    }
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function fire(reason: StopReason): StopReason {
    stopped = true;
    stop();
    options.onStop(reason);
    return reason;
  }

  function quietSince(asked: number): number {
    const polled = options.catalog?.seenAt() ?? null;
    const polledAt = polled === null ? NaN : Date.parse(polled);
    return Math.max(startedAt, asked, lastWindowAt, Number.isNaN(polledAt) ? -Infinity : polledAt);
  }

  function anySessionOpen(): boolean | null {
    try {
      return options.agentSessions.openSessions().length > 0;
    } catch {
      return null;
    }
  }

  function check(): StopReason | null {
    if (stopped) return null;
    if (folderGone()) return fire(REASON.STATE_DIR_GONE);
    if (options.alwaysOn === true) return null;

    const at = clock();
    if (lastCheckAt !== null && at - lastCheckAt > INTERVALS_THAT_MEAN_SLEEP * sweepMs) lastWindowAt = at;
    lastCheckAt = at;

    const asked = askedAt();
    if (asked === null) return null;
    if (options.reviews.openWindowReviews().length > 0) {
      lastWindowAt = at;
      return null;
    }
    if (at - quietSince(asked) < graceMs) return null;

    const open = anySessionOpen();
    if (open === null) return null;
    withdrawAsk();
    if (open) return null;
    say(
      "stopping: no open agent session, no open review window and no Library poll for " +
        String(Math.round(graceMs / 1000)) +
        " seconds since the last session close left this helper running"
    );
    return fire(REASON.QUIET);
  }

  function start(): void {
    if (timer !== null || stopped) return;
    timer = setInterval(() => {
      try {
        check();
      } catch (error) {
        say("self-stop check failed: " + (error instanceof Error ? error.message : String(error)));
      }
    }, sweepMs);
    timer.unref();
  }

  return { check, start, stop };
}
