/*
 * read-when: A window is wrongly refused a review, or two tabs both hold one.
 */

import { failure } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import { elapsedPhrase } from "../../../domain/elapsed.ts";
import { nowIso } from "../../../domain/mint.ts";
import { shortPath } from "../../../domain/page-identity.ts";
import type { StoragePort } from "./browser-storage.ts";
import { readJson, writeJson } from "./stored-json.ts";

export interface LockPort {
  request(
    name: string,
    options: { readonly ifAvailable?: boolean },
    granted: (lock: unknown) => Promise<void> | null
  ): Promise<unknown>;
}

export interface WindowHolder {
  readonly window_id: string;
  readonly since: string | null;
  readonly path: string | null;
}

export type WindowClaim =
  | { readonly acquired: true; readonly holder: WindowHolder; readonly failure: null; readonly reason: null; readonly unchecked: boolean }
  | {
      readonly acquired: false;
      readonly holder: WindowHolder | null;
      readonly failure: Failure;
      readonly reason: string;
      readonly unchecked: false;
    };

export interface WindowClaimPorts {
  readonly storage: StoragePort;
  readonly locks: LockPort | null;
  readonly windowId: string;
  readonly onTaken: (reviewId: string) => void;
}

export interface WindowClaims {
  claimWindow: (reviewId: string) => Promise<WindowClaim>;
  releaseWindow: (reviewId: string) => void;
}

export const RELOAD_WAIT_MS = 5000;

const HOLDER_PREFIX = "lahe.holder.v1:";
const LOCK_PREFIX = "lahe.window.v1:";

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function pagePath(): string | null {
  const location: unknown = Reflect.get(globalThis, "location");
  return typeof location === "object" && location !== null && "pathname" in location ? textOrNull(location.pathname) : null;
}

function describe(holder: WindowHolder | null): string {
  if (!holder) return "another window";
  const name = holder.path === null ? "" : shortPath(holder.path);
  const where = name === "" ? "" : " on " + name;
  const when = holder.since === null ? "" : ", open " + elapsedPhrase(holder.since);
  return "the window" + where + when;
}

function refusedBy(holder: WindowHolder | null): WindowClaim {
  const where = describe(holder);
  return {
    acquired: false,
    holder,
    failure: failure("SECOND_WINDOW_REFUSED", where),
    reason: "This review is already open in " + where + ".",
    unchecked: false
  };
}

export function createWindowClaims(ports: WindowClaimPorts): WindowClaims {
  const { storage, locks, windowId, onTaken } = ports;
  const releases = new Map<string, () => void>();
  const asked = new Set<string>();

  function readHolder(reviewId: string): WindowHolder | null {
    try {
      const stored = readJson(storage, HOLDER_PREFIX + reviewId);
      if (!isJsonObject(stored)) return null;
      return {
        window_id: textOrNull(stored["window_id"]) ?? "",
        since: textOrNull(stored["since"]),
        path: textOrNull(stored["path"])
      };
    } catch {
      return null;
    }
  }

  function take(reviewId: string, unchecked: boolean): WindowClaim {
    const holder: WindowHolder = { window_id: windowId, since: nowIso(), path: pagePath() };
    try {
      writeJson(storage, HOLDER_PREFIX + reviewId, holder);
    } catch {
      onTaken(reviewId);
      return { acquired: true, holder, failure: null, reason: null, unchecked };
    }
    onTaken(reviewId);
    return { acquired: true, holder, failure: null, reason: null, unchecked };
  }

  function ask(webLocks: LockPort, reviewId: string, first: boolean, answer: (claim: WindowClaim) => void): void {
    const name = LOCK_PREFIX + reviewId;
    let answered = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;

    function settle(claim: WindowClaim): void {
      answered = true;
      clearTimeout(deadline);
      answer(claim);
    }

    function keep(): Promise<void> {
      const kept = new Promise<void>((release) => {
        releases.set(reviewId, release);
      });
      settle(take(reviewId, false));
      return kept;
    }

    function request(options: { readonly ifAvailable?: boolean }, granted: (lock: unknown) => Promise<void> | null): void {
      const unchecked = (): void => {
        if (!answered) settle(take(reviewId, true));
      };
      try {
        Promise.resolve(webLocks.request(name, options, granted)).catch(unchecked);
      } catch {
        unchecked();
      }
    }

    request({ ifAvailable: true }, (lock) => {
      if (lock) return keep();
      const holder = readHolder(reviewId);
      if (!first || holder?.window_id !== windowId) {
        settle(refusedBy(holder));
        return null;
      }
      deadline = setTimeout(() => {
        settle(refusedBy(holder));
      }, RELOAD_WAIT_MS);
      request({}, () => (answered ? null : keep()));
      return null;
    });
  }

  return {
    claimWindow: (reviewId) => {
      const first = !asked.has(reviewId);
      asked.add(reviewId);
      if (!locks) return Promise.resolve(take(reviewId, true));
      if (releases.has(reviewId)) return Promise.resolve(take(reviewId, false));
      return new Promise((resolve) => {
        ask(locks, reviewId, first, resolve);
      });
    },
    releaseWindow: (reviewId) => {
      releases.get(reviewId)?.();
      releases.delete(reviewId);
      if (readHolder(reviewId)?.window_id !== windowId) return;
      try {
        storage.removeItem(HOLDER_PREFIX + reviewId);
      } catch {
        return;
      }
    }
  };
}
