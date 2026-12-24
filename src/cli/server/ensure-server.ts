/*
 * read-when: Changing when a command starts, replaces or leaves alone the running server.
 */

import childProcess from "node:child_process";
import path from "node:path";
import { DEFAULT_HOST } from "../../contract/server-address.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { CONTRACT_VERDICT, serverContractVerdict, SERVICE_CONTRACT } from "../../contract/service-contract.ts";
import { readyOrNull } from "../../server/store/ready-reading.ts";
import { realOrNull } from "../../server/store/real-paths.ts";
import { liveReviewerSentence, LIVE_WINDOW_MS, readLiveHolders } from "../../server/store/window-table.ts";
import type { Health } from "../../server/system/health-probe.ts";
import { installedFor, installedView } from "../../server/system/install-record.ts";
import { runsAsUs } from "../../server/system/one-server.ts";
import { waitForQuiet } from "../../server/system/quiet-moment.ts";
import { startThroughItem } from "../../server/system/service-manager.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import { serverPredatesSource, REASON as OLDER_THAN_CODE, sourceRootsOf } from "../../server/system/source-stamp.ts";
import { readStopMarker, stopMessage } from "../../server/system/stop-hold.ts";
import { LIMITS, pause } from "./ask-server.ts";
import { BIN, CLONE } from "../clone.ts";
import { findServer, isOnRecord, lookOnce, whyUnusable } from "./find-server.ts";
import type { FoundServer, UnusableServer } from "./find-server.ts";
import { stopServer } from "./stop-server.ts";

export const START_WAIT_MS = 40000;

const LOOK_EVERY_MS = 100;
const BUSY = "the helper was busy taking a reviewer's changes, so it was left running; the next lahe command replaces it";

type Failure = "unanswered" | "unidentified" | "newer-contract" | "other-clone" | "other";
type Failed = { readonly state: "failed"; readonly why: string; readonly because: Failure };
type Running = { readonly state: "running"; readonly health: Health };
export type Ensured =
  | (Running & { readonly change: "none" | "started" })
  | (Running & { readonly change: "replaced"; readonly why: "older-code" | "older-contract"; readonly sentence: string })
  | (Running & { readonly change: "kept"; readonly sentence: string })
  | Failed;

export interface EnsureOptions {
  readonly found?: FoundServer | undefined;
  readonly session?: string | null | undefined;
  readonly nowMs?: number | undefined;
  readonly quietMs?: number | undefined;
  readonly quietMaxMs?: number | undefined;
  readonly waitMs?: number | undefined;
  readonly runner?: CommandRunner | undefined;
  readonly serveArgs?: readonly string[] | undefined;
}

export interface Elsewhere {
  readonly port: number;
  readonly answers: boolean;
  readonly why: string;
}

function failed(why: string, because: Failure = "other"): Failed {
  return { state: "failed", why, because };
}

function unusable(dir: string, port: number, found: UnusableServer): Failed {
  const quiet = found.state === "silent" || found.state === "starting";
  return failed(whyUnusable(dir, port, found), quiet ? "unanswered" : "other");
}

export async function ourServerElsewhere(dir: string, port: number): Promise<Elsewhere | null> {
  const ready = readyOrNull(dir);
  if (ready === null || ready.port === port || ready.state_dir !== realOrNull(dir)) return null;
  const found = await findServer(dir, ready.port, { startingMs: LIMITS.startingMs });
  if (found.state === "starting" || (found.state === "silent" && runsAsUs(ready.pid))) {
    return { port: ready.port, answers: false, why: whyUnusable(dir, ready.port, found) };
  }
  if (found.state !== "ours" || !isOnRecord(dir, ready.port, found.health)) return null;
  if ((await lookOnce(dir, ready.port)).state === "none") return null;
  const at = String(ready.port);
  return {
    port: ready.port,
    answers: true,
    why:
      "the helper for this state folder is already running on port " +
      at +
      ", so a second one was not started: two would write the same files. Run the same command with --port " +
      at +
      " to use it"
  };
}

function otherClone(installed: JsonObject | null): string | null {
  const clone = installed === null ? null : installedView(installed).clone;
  if (clone === null || clone === "") return null;
  const here = realOrNull(CLONE) ?? CLONE;
  if ((realOrNull(clone) ?? path.resolve(clone)) === here) return null;
  return (
    "the login item runs " +
    clone +
    ", whose helper is older than this clone needs. Run `lahe install` from this clone (" +
    here +
    ") to have the login item run it instead"
  );
}

function predatesItsCode(health: Health, installed: JsonObject | null): boolean {
  const clone = installed === null ? null : installedView(installed).clone;
  return serverPredatesSource(health.started_at, clone === null || clone === "" ? {} : { roots: sourceRootsOf(clone) }).stale;
}

async function whyKept(dir: string, installed: JsonObject | null, options: EnsureOptions): Promise<string | null> {
  if (installed !== null) {
    return (await waitForQuiet(dir, { quietMs: options.quietMs, maxMs: options.quietMaxMs })) ? null : BUSY;
  }
  const holders = readLiveHolders(dir, LIVE_WINDOW_MS, options.nowMs);
  return holders.length === 0 ? null : liveReviewerSentence(holders);
}

interface Child {
  ended: string | null;
  stop(): void;
}

function spawned(dir: string, port: number, serveArgs: readonly string[]): Child {
  const args = [BIN, "serve", "--port", String(port), "--state-dir", dir, ...serveArgs];
  const child = childProcess.spawn(process.execPath, args, { detached: true, stdio: "ignore" });
  const its: Child = {
    ended: null,
    stop() {
      child.kill("SIGTERM");
    }
  };
  child.on("exit", (code, signal) => {
    its.ended = signal ?? String(code);
  });
  child.on("error", (error) => {
    its.ended = error.message;
  });
  child.unref();
  return its;
}

async function whyItEnded(dir: string, port: number, how: string): Promise<Failed | null> {
  const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
  if (found.state === "ours") return null;
  if (found.state !== "none") return unusable(dir, port, found);
  const elsewhere = await ourServerElsewhere(dir, port);
  if (elsewhere !== null) return failed(elsewhere.why, elsewhere.answers ? "other" : "unanswered");
  return failed(
    "the helper exited (" +
      how +
      ") before it answered on " +
      DEFAULT_HOST +
      ":" +
      String(port) +
      ". Run `lahe serve --port " +
      String(port) +
      "` yourself to see why"
  );
}

async function waitForStart(dir: string, port: number, waitMs: number, child: Child): Promise<Running | Failed> {
  const began = Date.now();
  let saidStarting = false;
  let looksAtChild = true;
  for (;;) {
    const ended = looksAtChild ? child.ended : null;
    const seen = await lookOnce(dir, port);
    if (seen.state === "ours" && isOnRecord(dir, port, seen.health)) return { state: "running", health: seen.health };
    if (seen.state === "other-folder") {
      child.stop();
      return unusable(dir, port, seen);
    }
    if (seen.state === "starting") saidStarting = true;
    if (ended !== null) {
      const why = await whyItEnded(dir, port, ended);
      if (why !== null) return why;
      looksAtChild = false;
    } else if (Date.now() - began >= (saidStarting ? Math.max(waitMs, LIMITS.startingMs) : waitMs)) {
      if (seen.state === "starting") return unusable(dir, port, seen);
      return failed(
        "the helper has not answered within " +
          String(Math.round(waitMs / 1000)) +
          " seconds. It may still be starting: run the same command again",
        "unanswered"
      );
    }
    await pause(LOOK_EVERY_MS);
  }
}

async function startItem(installed: JsonObject, dir: string, port: number, options: EnsureOptions): Promise<Running | Failed> {
  const last: { seen: FoundServer; startingSince: number | null } = { seen: { state: "none" }, startingSince: null };
  const settled = async (): Promise<boolean> => {
    const seen = await lookOnce(dir, port);
    last.seen = seen;
    if (seen.state === "starting") last.startingSince ??= Date.now();
    return seen.state === "other-folder" || (seen.state === "ours" && isOnRecord(dir, port, seen.health));
  };
  try {
    await startThroughItem(installed, settled, { runner: options.runner, waitMs: options.waitMs });
  } catch (error) {
    let up = false;
    while (!up && last.startingSince !== null && Date.now() - last.startingSince < LIMITS.startingMs) {
      await pause(LOOK_EVERY_MS);
      up = await settled();
    }
    if (!up && last.seen.state === "starting") return unusable(dir, port, last.seen);
    if (!up) return failed(error instanceof Error ? error.message : String(error), "unanswered");
  }
  const { seen } = last;
  if (seen.state === "ours") return { state: "running", health: seen.health };
  return seen.state === "none" ? failed("the helper stopped again right after it started") : unusable(dir, port, seen);
}

async function identified(dir: string, port: number): Promise<Running | Failed> {
  const ends = Date.now() + LIMITS.identifyMs;
  for (;;) {
    const seen = await lookOnce(dir, port);
    if (seen.state === "ours" && isOnRecord(dir, port, seen.health)) return { state: "running", health: seen.health };
    if (Date.now() >= ends) {
      return failed(
        "the server on " +
          DEFAULT_HOST +
          ":" +
          String(port) +
          " did not identify itself as this state folder's helper. It may only be slow, so run the same command again",
        "unanswered"
      );
    }
    await pause(LOOK_EVERY_MS);
  }
}

async function startServer(dir: string, port: number, options: EnsureOptions): Promise<Running | Failed> {
  const marker = readStopMarker(dir);
  if (marker !== null) return failed(stopMessage(marker));
  const elsewhere = await ourServerElsewhere(dir, port);
  if (elsewhere !== null) return failed(elsewhere.why, elsewhere.answers ? "other" : "unanswered");
  const installed = installedFor(dir, port);
  if (installed !== null) return startItem(installed, dir, port, options);
  return waitForStart(dir, port, options.waitMs ?? START_WAIT_MS, spawned(dir, port, options.serveArgs ?? []));
}

export async function replaceServer(
  dir: string,
  port: number,
  old: Health,
  because: string,
  options: EnsureOptions = {}
): Promise<(Running & { readonly change: "none" | "started" }) | Failed> {
  const marker = readStopMarker(dir);
  if (marker !== null) return failed(stopMessage(marker));
  const stopped = await stopServer(dir, because, options.session, old);
  if (stopped.state === "silent") return unusable(dir, stopped.port, { state: "silent", why: stopped.why });
  if (stopped.state === "failed") return failed(stopped.why);
  if (stopped.state !== "stopped") {
    const now = await findServer(dir, port);
    if (now.state === "ours" && now.health.started_at !== old.started_at) {
      const fresh = await identified(dir, port);
      if (fresh.state === "running") return { ...fresh, change: "none" };
    }
    if (now.state !== "none") {
      return stopped.state === "none"
        ? failed("refusing to replace an older helper whose process identity cannot be verified", "unidentified")
        : failed("refusing to stop an unverified pid from service.json");
    }
  }
  const started = await startServer(dir, port, options);
  return started.state === "failed" ? started : { ...started, change: "started" };
}

export async function ensureServer(dir: string, port: number, options: EnsureOptions = {}): Promise<Ensured> {
  const found = options.found ?? (await findServer(dir, port, { startingMs: LIMITS.startingMs }));
  if (found.state === "none") {
    const started = await startServer(dir, port, options);
    return started.state === "failed" ? started : { ...started, change: "started" };
  }
  if (found.state !== "ours") return unusable(dir, port, found);
  const { health } = found;
  const installed = installedFor(dir, port);
  const verdict = serverContractVerdict(health);
  const theirs = typeof health.service_contract === "number" ? String(health.service_contract) : "0";
  if (verdict === CONTRACT_VERDICT.NEWER) {
    return failed("the running helper uses newer service contract " + theirs + "; update this clone before changing the session", "newer-contract");
  }
  const older = verdict === CONTRACT_VERDICT.OLDER;
  const clone = older ? otherClone(installed) : null;
  if (clone !== null) return failed(clone, "other-clone");
  if (!older) {
    const isCurrent = !predatesItsCode(health, installed);
    const sentence = isCurrent ? null : await whyKept(dir, installed, options);
    if (isCurrent || sentence !== null) {
      const running: Running | Failed = options.found === undefined ? await identified(dir, port) : { state: "running", health };
      if (running.state === "failed") return running;
      return sentence === null ? { ...running, change: "none" } : { ...running, change: "kept", sentence };
    }
  }
  const sentence = older
    ? "the verified helper uses older service contract " + theirs + "; this clone requires " + String(SERVICE_CONTRACT)
    : OLDER_THAN_CODE;
  const replaced = await replaceServer(dir, port, health, sentence, options);
  if (replaced.state === "failed" || replaced.change === "none") return replaced;
  return { ...replaced, change: "replaced", why: older ? "older-contract" : "older-code", sentence };
}
