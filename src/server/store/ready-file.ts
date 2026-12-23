/*
 * read-when: Changing service.json, how commands find the running server, or when it is written.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { API_VERSION, SERVICE_CONTRACT } from "../../contract/service-contract.ts";
import type { HelperLog } from "./helper-log.ts";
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
  stop(): void;
}

export function createReadyFile(options: {
  readonly dir: string;
  readonly log: HelperLog;
  readonly reviews: () => Iterable<ReadyReview>;
}): ReadyFile {
  const { dir, log } = options;
  let details: (ReadyDetails & { readonly started_at: string }) | null = null;
  let waiting: NodeJS.Timeout | null = null;
  let changed = false;
  let changeWrittenAt = Number.NEGATIVE_INFINITY;

  function superseded(): boolean {
    try {
      const ready: unknown = JSON.parse(fs.readFileSync(readyPath(dir), "utf8"));
      return isJsonObject(ready) && typeof ready["pid"] === "number" && ready["pid"] !== process.pid;
    } catch {
      return false;
    }
  }

  function flush(): void {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
    changed = false;
    if (details === null || !fs.existsSync(dir)) return;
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
      ...(Boolean(details.install) && { install: details.install })
    };
    try {
      ensureDir(dir);
      writeAtomic(readyPath(dir), JSON.stringify(payload, null, 2) + "\n");
    } catch (error) {
      log.helperLog("could not write service.json: " + (error instanceof Error ? error.message : String(error)));
    }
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
