/*
 * read-when: Changing how a command tells a running server from a busy one, a starting one, another program or none.
 */

import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/helper-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { readyOrNull } from "../../server/store/ready-reading.ts";
import type { Health } from "../../server/system/health-probe.ts";
import { differentFolderSentence, stateFolderMismatch } from "../../server/system/state-id.ts";
import { ask, askOnce, LIMITS, pause } from "./ask-server.ts";

const ODD_ANSWERS_TO_TELL = 2;
const PAUSE_MS = 250;
const STILL_STARTING = "it is still starting";

export type FoundServer =
  | { readonly state: "ours"; readonly health: Health }
  | { readonly state: "other-folder"; readonly health: Health }
  | { readonly state: "starting"; readonly why: typeof STILL_STARTING }
  | { readonly state: "silent"; readonly why: string }
  | { readonly state: "stranger" }
  | { readonly state: "none" };

export type UnusableServer = Exclude<FoundServer, { readonly state: "ours" | "none" }>;

export interface FindOptions {
  readonly totalMs?: number | undefined;
  readonly startingMs?: number | undefined;
}

function whose(dir: string, body: unknown): FoundServer {
  if (!isJsonObject(body) || body["ok"] !== true) return { state: "stranger" };
  const health: Health = { ...body, ok: true };
  if (stateFolderMismatch(dir, health)) return { state: "other-folder", health };
  return health.starting === true ? { state: "starting", why: STILL_STARTING } : { state: "ours", health };
}

export async function lookOnce(dir: string, port: number): Promise<FoundServer> {
  const answer = await askOnce({ port, route: "health" }, LIMITS.tryMs);
  if (answer.state === "nobody") return { state: "none" };
  if (answer.state === "silent") return answer;
  return answer.state === "answer" && answer.status === 200 ? whose(dir, answer.body) : { state: "stranger" };
}

export async function findServer(dir: string, port: number, options: FindOptions = {}): Promise<FoundServer> {
  const totalMs = options.totalMs ?? LIMITS.totalMs;
  const startingMs = options.startingMs ?? 0;
  const startingEnds = Date.now() + Math.max(totalMs, startingMs);
  let deadline = Date.now() + totalMs;
  for (let odd = 0; ; ) {
    const asked = await ask({
      dir,
      port,
      route: "health",
      about: "health",
      anyAnswer: true,
      totalMs: Math.max(1, deadline - Date.now())
    });
    if (asked.state === "nobody") return { state: "none" };
    if (asked.state === "silent") return asked;
    const found: FoundServer = asked.state === "answered" ? whose(dir, asked.body) : { state: "stranger" };
    if (found.state === "stranger") odd += 1;
    else if (found.state !== "starting") return found;
    if (odd === ODD_ANSWERS_TO_TELL) return found;
    if (found.state === "starting") {
      if (Date.now() + PAUSE_MS >= startingEnds) return found;
      if (startingMs > 0) deadline = Date.now() + totalMs;
    }
    await pause(PAUSE_MS);
  }
}

export function silence(port: number, why: string): string {
  const at = "the helper on " + DEFAULT_HOST + ":" + String(port);
  return why === STILL_STARTING ? at + " is still starting" : at + " is there and did not answer (" + why + ")";
}

export function whyUnusable(dir: string, port: number, found: UnusableServer): string {
  switch (found.state) {
    case "silent":
    case "starting":
      return silence(port, found.why) + ". It was left running, so run the same command again";
    case "other-folder":
      return differentFolderSentence(DEFAULT_HOST, port, dir);
    case "stranger":
      return "port " + String(port) + " is taken by something that is not a lahe helper. Free it, or use --port <n>";
  }
}

export async function findAnswering(dir: string, port: number): Promise<Health | null> {
  const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
  if (found.state === "ours") return found.health;
  if (found.state === "none") return null;
  throw new Error(whyUnusable(dir, port, found));
}

export function whyNoRecord(dir: string, health: Health): string | null {
  if (typeof health.state_id !== "string" || readyOrNull(dir) !== null) return null;
  return "service.json could not be read; the helper writes it again within 15 seconds, so run the same command again";
}

export function isOnRecord(dir: string, health: Health): boolean {
  const ready = readyOrNull(dir);
  return ready !== null && ready.started_at === health.started_at;
}

export function serverPort(dir: string, flag: number | null): number {
  return flag ?? readyOrNull(dir)?.port ?? DEFAULT_PORT;
}
