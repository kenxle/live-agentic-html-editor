/*
 * read-when: Changing service.json, how commands find the running server, or when it is written.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { API_VERSION, SERVICE_CONTRACT } from "../../contract/service-contract.ts";
import { processAlive } from "../system/process-alive.ts";
import { readToken } from "../system/state-id.ts";
import type { ServerLog } from "./server-log.ts";
import { findReady } from "./ready-reading.ts";
import { realOrNull } from "./real-paths.ts";
import type { Review } from "./review-record.ts";
import { ensureDir, readyPath, writeAtomic } from "./state-dir.ts";

export const READY_SAVE_MS = 1000;

export type ReadyReview = { readonly id: string } & Pick<Review, "token" | "origins"> &
  Partial<Pick<Review, "agent_session_id">>;

export interface ReadyDetails {
  readonly port: number;
  readonly started_at?: string | undefined;
  readonly pages?: unknown;
  readonly always_on?: boolean | undefined;
  readonly install?: unknown;
}

export interface ReadyFile {
  port(): number | null;
  write(details: ReadyDetails): void;
  now(): void;
  soon(): void;
  superseded(): boolean;
  mend(stateId: string | null): void;
  stop(): void;
}

function pidNamed(dir: string): number | null {
  try {
    const ready: unknown = JSON.parse(fs.readFileSync(readyPath(dir), "utf8"));
    return isJsonObject(ready) && typeof ready["pid"] === "number" ? ready["pid"] : null;
  } catch {
    return null;
  }
}

type Fault = "torn" | "missing" | "naming a process that is gone";

function judged(dir: string): "ours" | "leave" | Fault {
  const found = findReady(dir);
  if (found.state === "unreadable") return "leave";
  if (found.state === "none") return "missing";
  const pid = found.state === "read" ? found.value.pid : pidNamed(dir);
  if (pid !== null && pid !== process.pid) return processAlive(pid) ? "leave" : "naming a process that is gone";
  return found.state === "read" ? "ours" : "torn";
}

function keyOf(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    return [stat.mtimeMs, stat.size, stat.ino].join(":");
  } catch {
    return null;
  }
}

export function createReadyFile(options: {
  readonly dir: string;
  readonly log: ServerLog;
  readonly reviews: () => Iterable<ReadyReview>;
}): ReadyFile {
  const { dir, log } = options;
  let details: (ReadyDetails & { readonly started_at: string }) | null = null;
  let waiting: NodeJS.Timeout | null = null;
  let changed = false;
  let changeWrittenAt = Number.NEGATIVE_INFINITY;
  let oursAt: string | null = null;
  let mendFailed = false;

  function superseded(): boolean {
    const pid = pidNamed(dir);
    return pid !== null && pid !== process.pid;
  }

  function write(): string | null {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
    changed = false;
    if (details === null || !fs.existsSync(dir)) return null;
    const reviews = Object.fromEntries(
      Array.from(options.reviews(), (review) => {
        const session = review.agent_session_id;
        return [
          review.id,
          {
            token: review.token,
            origins: review.origins,
            agent_session_id: session === undefined || session === "" ? "legacy" : session
          }
        ];
      })
    );
    const payload = {
      port: details.port,
      pid: process.pid,
      started_at: details.started_at,
      api: API_VERSION,
      service_contract: SERVICE_CONTRACT,
      reviews,
      ...(Boolean(details.pages) && { pages: details.pages }),
      always_on: details.always_on === true,
      state_dir: realOrNull(dir) ?? dir,
      ...(Boolean(details.install) && { install: details.install })
    };
    try {
      ensureDir(dir);
      writeAtomic(readyPath(dir), JSON.stringify(payload, null, 2) + "\n");
      return null;
    } catch (error) {
      return "could not write service.json: " + (error instanceof Error ? error.message : String(error));
    }
  }

  function flush(): void {
    const failed = write();
    if (failed !== null) log.serverLog(failed);
  }

  function mend(stateId: string | null): void {
    if (details === null || stateId === null) return;
    const key = keyOf(readyPath(dir));
    if (key !== null && key === oursAt) return;
    const found = judged(dir);
    oursAt = found === "ours" ? key : null;
    if (found === "ours" || found === "leave") return;
    const folder = readToken(dir);
    if (folder.state !== "token" || folder.token !== stateId) return;
    const failed = write();
    if (failed === null) log.serverLog("service.json was " + found + ", so it was written again");
    else if (!mendFailed) log.serverLog(failed);
    mendFailed = failed !== null;
  }

  function flushChange(): void {
    if (!changed) return;
    changeWrittenAt = Date.now();
    flush();
  }

  function soon(): void {
    if (details === null || changed) return;
    changed = true;
    const wait = changeWrittenAt + READY_SAVE_MS - Date.now();
    if (wait <= 0 || wait > READY_SAVE_MS) queueMicrotask(flushChange);
    else waiting ??= setTimeout(flushChange, wait).unref();
  }

  return {
    port: () => details?.port ?? null,
    write(next) {
      const started = next.started_at;
      details = { ...next, started_at: started === undefined || started === "" ? new Date().toISOString() : started };
      flush();
    },
    now: flush,
    soon,
    superseded,
    mend,
    stop() {
      if (!changed) return;
      if (superseded()) {
        if (waiting !== null) clearTimeout(waiting);
        waiting = null;
        changed = false;
      } else flush();
    }
  };
}
