/*
 * read-when: Changing which window holds a review, when a holder counts as gone, or what a refused window is told.
 */

import crypto from "node:crypto";
import { elapsedPhrase } from "../../domain/elapsed.ts";
import type { HelperLog } from "./helper-log.ts";
import { LIVE_WINDOW_MS, QUIET_STALE_AFTER_MS, readTable, STALE_AFTER_MS, windowOf, writeTable } from "./window-table.ts";
import type { Holder } from "./window-table.ts";

export const HEARTBEAT_SECONDS = 10;
export const QUIET_HEARTBEAT_SECONDS = 300;
export const RELEASE_GRACE_MS: number = 60 * 1000;
export const BEAT_SAVE_MS: number = 5 * 1000;
export const FORGET_AFTER_MS: number = 24 * 60 * 60 * 1000;

const NONCE_MAX = 128;

export interface ClaimRequest {
  readonly window_id: string;
  readonly session_secret?: string | undefined;
  readonly takeover?: boolean | undefined;
  readonly quiet?: boolean | undefined;
  readonly claim_nonce?: string | undefined;
}

interface ClaimFields {
  readonly since: string;
  readonly heartbeat_seconds: number;
  readonly quiet_heartbeat_seconds: number;
}

export interface Granted extends ClaimFields {
  readonly granted: true;
  readonly reason: null;
  readonly took_over: boolean;
  readonly session_secret: string;
}

export interface Refused extends ClaimFields {
  readonly granted: false;
  readonly reason: string;
  readonly deposed: boolean;
  readonly took_over: false;
}

export type ClaimAnswer = Granted | Refused;

export interface HolderNow {
  readonly window_id: string;
  readonly since: string;
  readonly stale: boolean;
  readonly quiet: boolean;
}

export interface LiveHolder {
  readonly review: string;
  readonly window_id: string;
  readonly since: string;
  readonly quiet_ms: number;
}

export interface WindowHolders {
  claim(reviewId: string, request: ClaimRequest): ClaimAnswer;
  release(reviewId: string, secret: string | undefined): { readonly released: boolean };
  forget(reviewId: string): void;
  holderOf(reviewId: string): HolderNow | null;
  live(withinMs?: number): LiveHolder[];
  open(): string[];
  lastSeen(reviewId: string): number | null;
  restore(): void;
  save(): void;
  stalled(lateMs: number): void;
}

export interface WindowHoldersOptions {
  readonly dir: string;
  readonly log: HelperLog;
  readonly now?: (() => number) | undefined;
}

interface Held {
  readonly holder: Holder;
  readonly stalledBefore: number;
}

interface Released {
  readonly secret: string;
  readonly at: number;
}

function mintSessionSecret(): string {
  return crypto.randomBytes(24).toString("hex");
}

function secretsMatch(held: string | null, sent: string | null | undefined): boolean {
  if (typeof held !== "string" || typeof sent !== "string" || held === "") return false;
  const a = Buffer.from(held);
  const b = Buffer.from(sent);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function waitPhrase(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 120) return String(seconds) + " seconds";
  return String(Math.ceil(seconds / 60)) + " minutes";
}

function granted(holder: Holder, tookOver: boolean): Granted {
  return {
    granted: true,
    since: holder.since,
    heartbeat_seconds: HEARTBEAT_SECONDS,
    quiet_heartbeat_seconds: QUIET_HEARTBEAT_SECONDS,
    reason: null,
    took_over: tookOver,
    session_secret: holder.session_secret
  };
}

export function createWindowHolders(options: WindowHoldersOptions): WindowHolders {
  const { dir, log } = options;
  const now = options.now ?? Date.now;
  const held = new Map<string, Held>();
  const released = new Map<string, Released>();
  let stalledMs = 0;
  let forgivenUntil = Number.NEGATIVE_INFINITY;
  let savedAt = Number.NEGATIVE_INFINITY;
  let unwritten = false;
  let waiting: NodeJS.Timeout | null = null;

  function carried(one: Held): number {
    return stalledMs - one.stalledBefore;
  }

  function silentFor(one: Held): number {
    return now() - one.holder.last_seen - carried(one);
  }

  function isStale(one: Held): boolean {
    const silent = silentFor(one);
    if (silent <= windowOf(one.holder)) return false;
    return silent > QUIET_STALE_AFTER_MS || now() > forgivenUntil;
  }

  function write(): void {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
    savedAt = now();
    for (const [id, one] of held) if (silentFor(one) > FORGET_AFTER_MS) held.delete(id);
    const table = new Map([...held].map(([id, one]) => [id, { holder: one.holder, stalledMs: carried(one) }]));
    try {
      writeTable(dir, table, savedAt);
      unwritten = false;
    } catch (error) {
      unwritten = true;
      log.helperLog("could not write the window session table: " + (error instanceof Error ? error.message : String(error)));
    }
  }

  function saveSoon(): void {
    unwritten = true;
    const wait = savedAt + BEAT_SAVE_MS - now();
    if (wait > BEAT_SAVE_MS) write();
    else waiting ??= setTimeout(write, Math.max(0, wait)).unref();
  }

  function seat(reviewId: string, holder: Holder): void {
    held.set(reviewId, { holder, stalledBefore: stalledMs });
  }

  function wasJustReleased(reviewId: string, secret: string | undefined): secret is string {
    const mark = released.get(reviewId);
    if (mark === undefined) return false;
    if (now() - mark.at > RELEASE_GRACE_MS) {
      released.delete(reviewId);
      return false;
    }
    return secretsMatch(mark.secret, secret);
  }

  function refused(reviewId: string, one: Held, request: ClaimRequest): Refused {
    const { holder } = one;
    const deposed = secretsMatch(holder.deposed_secret, request.session_secret);
    const forLong = elapsedPhrase(holder.since_ms, { now: now() });
    const reason = deposed
      ? "another window took this review with Review here instead " + forLong + " ago."
      : "this review is already open in another window, which has been holding it " +
        forLong +
        ". Close that window, or wait " +
        waitPhrase(windowOf(holder)) +
        " after it stops responding and this one takes over.";
    log.helperLog(
      "review " +
        reviewId +
        ": refused window " +
        request.window_id +
        (deposed ? " (it was deposed by an explicit Review-here-instead)" : " (holder still alive)")
    );
    return {
      granted: false,
      since: holder.since,
      heartbeat_seconds: HEARTBEAT_SECONDS,
      quiet_heartbeat_seconds: QUIET_HEARTBEAT_SECONDS,
      reason,
      deposed,
      took_over: false
    };
  }

  function claim(reviewId: string, request: ClaimRequest): ClaimAnswer {
    const windowId = request.window_id;
    if (typeof windowId !== "string" || windowId === "") throw new Error("claimWindow: window_id is required");
    const one = held.get(reviewId);
    const at = now();
    const quiet = request.quiet === true;
    const sentNonce = request.claim_nonce;
    const nonce = typeof sentNonce === "string" && sentNonce !== "" && sentNonce.length <= NONCE_MAX ? sentNonce : null;

    if (one !== undefined && secretsMatch(one.holder.session_secret, request.session_secret)) {
      const urgent = one.holder.unconfirmed || one.holder.quiet !== quiet || silentFor(one) > windowOf(one.holder);
      const holder: Holder = { ...one.holder, last_seen: at, window_id: windowId, quiet, unconfirmed: false, claim_nonce: null };
      seat(reviewId, holder);
      if (urgent) write();
      else saveSoon();
      return granted(holder, false);
    }

    if (one !== undefined && one.holder.unconfirmed && !isStale(one) && secretsMatch(one.holder.claim_nonce, nonce)) {
      return granted(one.holder, false);
    }

    const sent = request.session_secret;
    if (one === undefined && wasJustReleased(reviewId, sent)) {
      const holder: Holder = {
        window_id: windowId,
        session_secret: sent,
        since: new Date(at).toISOString(),
        since_ms: at,
        last_seen: at,
        quiet,
        deposed_secret: null,
        unconfirmed: false,
        claim_nonce: null
      };
      seat(reviewId, holder);
      write();
      return granted(holder, false);
    }

    const takeover = request.takeover === true;
    const stale = one === undefined || isStale(one);
    if (one !== undefined && !stale && !takeover) return refused(reviewId, one, request);

    if (one !== undefined) {
      log.helperLog(
        "review " +
          reviewId +
          ": window " +
          windowId +
          (stale
            ? " took over from a holder whose heartbeat had been quiet for more than " + waitPhrase(windowOf(one.holder))
            : " took over on an explicit Review-here-instead")
      );
    }
    const holder: Holder = {
      window_id: windowId,
      session_secret: mintSessionSecret(),
      since: new Date(at).toISOString(),
      since_ms: at,
      last_seen: at,
      quiet,
      deposed_secret: one !== undefined && takeover && !stale ? one.holder.session_secret : null,
      unconfirmed: true,
      claim_nonce: nonce
    };
    released.delete(reviewId);
    seat(reviewId, holder);
    write();
    return granted(holder, one !== undefined);
  }

  function release(reviewId: string, secret: string | undefined): { readonly released: boolean } {
    const one = held.get(reviewId);
    if (one === undefined || !secretsMatch(one.holder.session_secret, secret)) return { released: false };
    held.delete(reviewId);
    released.set(reviewId, { secret: one.holder.session_secret, at: now() });
    write();
    log.helperLog("review " + reviewId + ": window " + one.holder.window_id + " released it on the way out");
    return { released: true };
  }

  function live(withinMs: number = LIVE_WINDOW_MS): LiveHolder[] {
    const at = now();
    return [...held]
      .flatMap(([review, { holder }]) => {
        const quietMs = at - holder.last_seen;
        return quietMs <= withinMs ? [{ review, window_id: holder.window_id, since: holder.since, quiet_ms: quietMs }] : [];
      })
      .sort((a, b) => a.quiet_ms - b.quiet_ms);
  }

  function restore(): void {
    const table = readTable(dir);
    const at = now();
    const gap = table.savedAt === null ? 0 : Math.max(0, at - table.savedAt);
    let kept = 0;
    let dropped = 0;
    for (const [id, { holder, stalledMs: before }] of table.holders) {
      const silentThen = (table.savedAt ?? at) - holder.last_seen - before;
      if (gap > QUIET_STALE_AFTER_MS || silentThen > windowOf(holder)) {
        dropped += 1;
        continue;
      }
      held.set(id, { holder, stalledBefore: stalledMs - before });
      kept += 1;
    }
    stalledMs += gap;
    forgivenUntil = at + STALE_AFTER_MS;
    if (kept > 0 || dropped > 0) {
      log.helperLog("window sessions restored: " + String(kept) + " still live, " + String(dropped) + " already past their staleness window");
    }
  }

  return {
    claim,
    release,
    forget(reviewId) {
      held.delete(reviewId);
      released.delete(reviewId);
      write();
    },
    holderOf(reviewId) {
      const one = held.get(reviewId);
      if (one === undefined) return null;
      const { window_id, since, quiet } = one.holder;
      return { window_id, since, stale: isStale(one), quiet };
    },
    live,
    open: () => [...held].flatMap(([id, one]) => (isStale(one) ? [] : [id])),
    lastSeen: (reviewId) => held.get(reviewId)?.holder.last_seen ?? null,
    restore,
    save() {
      if (unwritten || held.size > 0) write();
    },
    stalled(lateMs) {
      stalledMs += lateMs;
      forgivenUntil = Math.max(forgivenUntil, now() + Math.min(lateMs, STALE_AFTER_MS));
    }
  };
}
