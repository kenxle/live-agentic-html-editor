/*
 * read-when: Changing how an export asks the server for the whole review, or when an export says it is only this page's slice.
 */

import { CLIENT_LAYER, HEADER } from "../../../contract/headers.ts";
import { isValidItem } from "../../../contract/item-check.ts";
import type { Item } from "../../../contract/record.ts";
import { route } from "../../../contract/routes.ts";

export interface ProbeRequest {
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}
export interface ProbeResponse {
  readonly status: number;
  json(): Promise<unknown>;
}
export type ProbeFetch = (url: string, request: ProbeRequest) => Promise<ProbeResponse>;
export type ProbeAnswer =
  | { readonly reachable: false; readonly via: "sync"; readonly reason: "csp_refused"; readonly status: null; readonly body: null }
  | { readonly reachable: false; readonly via: "no_fetch"; readonly reason: "no fetch here"; readonly status: null; readonly body: null }
  | { readonly reachable: true; readonly via: "helper"; readonly reason: null; readonly status: number; readonly body: unknown }
  | { readonly reachable: false; readonly via: "helper"; readonly reason: string; readonly status: number | null; readonly body: unknown };

export interface ReviewQuestion {
  readonly serverOrigin: string;
  readonly review: () => string;
  readonly token: string;
  readonly isRefusedByPolicy: () => boolean;
  readonly fetching: ProbeFetch | null;
  readonly timers: { setTimeout(handler: () => void, ms: number): number; clearTimeout(id: number): void } | null;
}

const PROBE_TIMEOUT_MS = 4000;

export function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    if (error.message !== "") return error.message;
  }
  return String(error);
}

function isRecordList(value: unknown): value is Item[] {
  return Array.isArray(value) && value.length > 0 && value.every(isValidItem);
}

export function recordsFromBody(body: unknown): Item[] | null {
  if (typeof body !== "object" || body === null) return null;
  const list =
    "records" in body && Array.isArray(body.records) ? body.records : "items" in body ? body.items : null;
  return isRecordList(list) ? list : null;
}

export function unionById(local: readonly Item[], remote: readonly Item[]): Item[] {
  const union = [...local];
  const at = new Map(union.map((item, index) => [item.id, index]));
  for (const theirs of remote) {
    const index = at.get(theirs.id);
    if (index === undefined) {
      at.set(theirs.id, union.length);
      union.push(theirs);
    } else if (theirs.rev > (union[index]?.rev ?? 0)) {
      union[index] = theirs;
    }
  }
  return union;
}

export function ambientFetch(): ProbeFetch | null {
  if (!("fetch" in globalThis)) return null;
  const fetching = fetch.bind(globalThis);
  return (url, request) => fetching(url, request);
}

export async function askForReview(question: ReviewQuestion): Promise<ProbeAnswer> {
  const { fetching, timers } = question;
  if (question.isRefusedByPolicy()) return { reachable: false, via: "sync", reason: "csp_refused", status: null, body: null };
  if (fetching === null) return { reachable: false, via: "no_fetch", reason: "no fetch here", status: null, body: null };
  const url = question.serverOrigin + route("review.read").path + "?review=" + encodeURIComponent(question.review());
  const controller = new AbortController();
  const timer = timers?.setTimeout(() => {
    controller.abort();
  }, PROBE_TIMEOUT_MS);
  const disarm = (): void => {
    if (timer !== undefined) timers?.clearTimeout(timer);
  };
  try {
    const response = await fetching(url, {
      method: "GET",
      headers: { [HEADER.CLIENT]: CLIENT_LAYER, [HEADER.TOKEN]: question.token },
      signal: controller.signal
    });
    disarm();
    const body = await response.json().catch(() => null);
    const { status } = response;
    if (status === 200 || status === 501) return { reachable: true, via: "helper", reason: null, status, body };
    const reason = "helper answered " + String(status) + " for this review";
    return { reachable: false, via: "helper", reason, status, body };
  } catch (error) {
    disarm();
    const reason = controller.signal.aborted ? "the helper did not answer in time" : messageOf(error);
    return { reachable: false, via: "helper", reason, status: null, body: null };
  }
}
