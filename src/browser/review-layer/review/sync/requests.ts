/*
 * read-when: Changing what a request to Lahe carries, or how long the page waits for one.
 */

import { CLIENT_LAYER, HEADER, JSON_CONTENT_TYPE } from "../../../../contract/headers.ts";
import { isJsonObject } from "../../../../contract/json-object.ts";
import { HEALTH_FIELD, route } from "../../../../contract/routes.ts";
import type { ReviewRouteName } from "../../../../contract/routes.ts";
import { CONTRACT_VERDICT, helperContractVerdict } from "../../../../contract/service-contract.ts";
import { utf8ByteLength } from "../../../../contract/utf8.ts";

export const REQUEST_TIMEOUT_MS = 30000;
export const REQUEST_TIMEOUT_MAX_MS = 120000;
export const OUTAGE_GRACE_MS = 10000;

export type LayerRoute = Extract<
  ReviewRouteName,
  "events.append" | "replies.poll" | "records.read" | "window.claim" | "window.release" | "review.end"
>;

export type Answer =
  | { readonly kind: "ok"; readonly status: number; readonly body: unknown }
  | { readonly kind: "refused"; readonly status: number; readonly body: unknown }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "timed_out"; readonly waitedMs: number }
  | { readonly kind: "left" };

export interface Ask {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: string;
  readonly keepalive?: boolean;
  readonly onStillWaiting?: (sentAt: number) => void;
  readonly personWaits?: boolean;
}

export interface HealthAnswer {
  readonly answered: boolean;
  readonly addressKnown: boolean | null;
  readonly olderThanPage: number | null;
  readonly reviewRetired: boolean;
}

export type FetchPort = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface Requests {
  send(route: LayerRoute, ask?: Ask): Promise<Answer>;
  askHealth(): Promise<HealthAnswer>;
  oldestWaiting(): number | null;
  keepaliveInFlight(): number;
  timeouts(): number;
  stop(): void;
}

interface Waiting {
  readonly at: number;
  readonly keepaliveBytes: number;
  mark: ReturnType<typeof setTimeout> | null;
}

const NO_HEALTH: HealthAnswer = { answered: false, addressKnown: null, olderThanPage: null, reviewRetired: false };

function healthFrom(answer: Answer): HealthAnswer {
  if (answer.kind !== "ok" || !answer.body) return NO_HEALTH;
  const body = isJsonObject(answer.body) ? answer.body : {};
  const known = body[HEALTH_FIELD.ADDRESS_KNOWN];
  const contract = body["service_contract"];
  const older =
    typeof contract === "number" && Number.isInteger(contract) && helperContractVerdict(body) === CONTRACT_VERDICT.OLDER;
  return {
    answered: true,
    addressKnown: typeof known === "boolean" ? known : null,
    olderThanPage: older ? contract : null,
    reviewRetired: body[HEALTH_FIELD.REVIEW_RETIRED] === true
  };
}

function errorSaid(body: unknown): string | null {
  const error = isJsonObject(body) ? body["error"] : null;
  if (!isJsonObject(error)) return null;
  for (const said of [error["message"], error["code"]]) {
    if (typeof said === "string" && said !== "") return said;
  }
  return null;
}

export function codeOf(answer: Answer): string | null {
  const error = answer.kind === "refused" && isJsonObject(answer.body) ? answer.body["error"] : null;
  const code = isJsonObject(error) ? error["code"] : null;
  return typeof code === "string" ? code : null;
}

export function saidBy(answer: Answer): string | null {
  switch (answer.kind) {
    case "timed_out":
      return "the helper accepted the connection and did not answer within " + String(answer.waitedMs) + "ms";
    case "failed":
      return answer.reason;
    case "refused":
      return errorSaid(answer.body) ?? "HTTP " + String(answer.status);
    case "ok":
    case "left":
      return null;
  }
}

export function createRequests(options: {
  readonly review: string;
  readonly token: string;
  readonly helperOrigin: string;
  readonly fetch: FetchPort | null;
  readonly isLeaving: () => boolean;
}): Requests {
  const { review, token, helperOrigin, fetch: fetchPort, isLeaving } = options;
  const waiting = new Set<Waiting>();
  const limits = new Map<string, number>();
  let timedOutCount = 0;
  let healthAsked: Promise<HealthAnswer> | null = null;

  function address(path: string, query: Ask["query"]): string {
    const parts = Object.entries(query ?? {}).map(
      ([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)
    );
    return helperOrigin + path + (parts.length ? "?" + parts.join("&") : "");
  }

  function withoutToken(text: string): string {
    return token === "" ? text : text.split(token).join("(token)");
  }

  function bodyWithoutToken(body: unknown): unknown {
    return JSON.parse(JSON.stringify(body, (...[, value]: [string, unknown]) => (typeof value === "string" ? withoutToken(value) : value)));
  }

  async function exchange(kind: string, url: string, init: RequestInit, ask: Ask): Promise<Answer> {
    if (fetchPort === null) return { kind: "failed", reason: "no fetch in this environment" };
    const limit = ask.personWaits === true ? REQUEST_TIMEOUT_MS : (limits.get(kind) ?? REQUEST_TIMEOUT_MS);
    const controller = new AbortController();
    const out = { timedOut: false };
    const entry: Waiting = {
      at: Date.now(),
      keepaliveBytes: init.keepalive === true && typeof init.body === "string" ? utf8ByteLength(init.body) : 0,
      mark: null
    };
    waiting.add(entry);
    const report = ask.onStillWaiting;
    if (report) {
      entry.mark = setTimeout(() => {
        entry.mark = null;
        report(entry.at);
      }, OUTAGE_GRACE_MS);
    }
    const giveUp = setTimeout(() => {
      out.timedOut = true;
      timedOutCount += 1;
      limits.set(kind, Math.max(limits.get(kind) ?? REQUEST_TIMEOUT_MS, Math.min(limit * 2, REQUEST_TIMEOUT_MAX_MS)));
      controller.abort();
    }, limit);
    try {
      const response = await fetchPort(url, { ...init, redirect: "error", signal: controller.signal });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch (error: unknown) {
        if (out.timedOut) throw error;
      }
      limits.delete(kind);
      return response.ok
        ? { kind: "ok", status: response.status, body }
        : { kind: "refused", status: response.status, body: bodyWithoutToken(body) };
    } catch (error: unknown) {
      if (out.timedOut) return { kind: "timed_out", waitedMs: limit };
      if (isLeaving() || (error instanceof Error && error.name === "AbortError")) return { kind: "left" };
      return { kind: "failed", reason: withoutToken(error instanceof Error ? error.message : String(error)) };
    } finally {
      if (entry.mark !== null) clearTimeout(entry.mark);
      clearTimeout(giveUp);
      waiting.delete(entry);
    }
  }

  return {
    send: (name, ask = {}) => {
      const { method, path, mutating } = route(name);
      const headers: Record<string, string> = { [HEADER.CLIENT]: CLIENT_LAYER, [HEADER.TOKEN]: token };
      if (mutating) headers[HEADER.CONTENT_TYPE] = JSON_CONTENT_TYPE;
      const init: RequestInit = { method, headers };
      if (ask.body !== undefined) init.body = ask.body;
      if (ask.keepalive === true) init.keepalive = true;
      return exchange(name, address(path, ask.query), init, ask);
    },
    askHealth: () => {
      healthAsked ??= exchange("health", address(route("health").path, { review }), { method: "GET" }, {}).then(
        (answer) => {
          healthAsked = null;
          return healthFrom(answer);
        }
      );
      return healthAsked;
    },
    oldestWaiting: () => waiting.values().next().value?.at ?? null,
    keepaliveInFlight: () => [...waiting].reduce((sum, entry) => sum + entry.keepaliveBytes, 0),
    timeouts: () => timedOutCount,
    stop: () => {
      for (const entry of waiting) {
        if (entry.mark !== null) clearTimeout(entry.mark);
        entry.mark = null;
      }
    }
  };
}
