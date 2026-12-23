/*
 * read-when: Changing the Library's request queue, when a request expires, who may answer one, or when Pick this up requests are lost or stale.
 */

import crypto from "node:crypto";
import os from "node:os";
import { AGENT_LIVENESS } from "../../contract/agent-liveness.ts";
import { CATALOG } from "../../contract/library.ts";
import type {
  AttachedAgent,
  ExpiryReason,
  HandOver,
  ListedRequest,
  RequestState
} from "../../contract/library-list.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { createStore } from "../sessions/agent-sessions.ts";
import type { SessionRead } from "../sessions/agent-sessions.ts";
import { isListening, pidAlive } from "../sessions/liveness.ts";
import { cleanName } from "../sessions/session-names.ts";
import { createHelperLog } from "../store/helper-log.ts";
import { readAttach } from "./attach.ts";
import type { Attach } from "./attach.ts";
import { createRequestFile, isAnswerStatus, isHandOver } from "./request-file.ts";
import type { AnswerLine, ExpiryLine, ReadText, RequestLine, StoredRequest } from "./request-file.ts";

export const ACTION = { PICKUP: "pickup", LAUNCH: "launch" } as const;
export const ACTIONS: readonly HandOver[] = [ACTION.PICKUP, ACTION.LAUNCH];
export const ANSWER_STATUS = { DONE: "done", REFUSED: "refused" } as const;
export const ANSWER_STATUSES: readonly string[] = [ANSWER_STATUS.DONE, ANSWER_STATUS.REFUSED];
export const LAUNCHER_FOR = "helper";
export const LAUNCHER_NAME = "the Library";

export interface QueueOptions {
  readonly dir: string;
  readonly writeExpired?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly readFile?: ReadText | undefined;
}

export interface NewRequest {
  readonly action?: unknown;
  readonly review?: unknown;
  readonly session?: unknown;
  readonly for?: unknown;
}

export type Appended =
  | { readonly ok: true; readonly request: RequestLine }
  | { readonly ok: false; readonly code: "BAD_REQUEST"; readonly message: string }
  | { readonly ok: false; readonly code: "PROTO_REQUEST_PENDING" | "PROTO_QUEUE_FULL" };

export interface NewAnswer {
  readonly id?: unknown;
  readonly by?: unknown;
  readonly status?: unknown;
  readonly text?: unknown;
}

export type Answered =
  | { readonly ok: true; readonly answer: AnswerLine; readonly request: RequestLine }
  | { readonly ok: false; readonly reason: "bad_status" | "too_long" | "unknown" }
  | { readonly ok: false; readonly reason: "not_for"; readonly request: RequestLine }
  | { readonly ok: false; readonly reason: "answered"; readonly request: RequestLine; readonly first: AnswerLine };

export type RequestLookup = (reviewId: string) => ListedRequest | null;

export interface AttachedNow extends AttachedAgent {
  readonly at: string | null;
}

export interface RequestQueue {
  append(input: NewRequest, nowMs: number): Appended;
  answer(input: NewAnswer, nowMs: number): Answered;
  confirms(requestId: unknown, sessionId: string, nowMs: number): boolean;
  pending(nowMs: number): RequestLine[];
  pendingFor(sessionId: string, nowMs: number): RequestLine[];
  requestFor(reviewId: string, nowMs: number): ListedRequest | null;
  requestsAt(nowMs: number): RequestLookup;
  readAttached(nowMs: number): AttachedNow | null;
}

interface Resolved extends StoredRequest {
  readonly state: RequestState;
}

function within(iso: string, nowMs: number, windowMs: number): boolean {
  const then = Date.parse(iso);
  return !Number.isNaN(then) && nowMs - then < windowMs;
}

type Gone = "closed" | "quiet" | null;

function expiryOf(request: RequestLine, nowMs: number, attach: Attach | null, gone: () => Gone): ExpiryReason | null {
  if (request.for !== LAUNCHER_FOR) {
    if (attach?.session !== request.for) return "attach_changed";
    const why = gone();
    const justAsked = within(request.at, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS);
    if (why === "closed" || (why === "quiet" && !justAsked)) return "monitor_dead";
  }
  return within(request.at, nowMs, CATALOG.REQUEST_EXPIRY_MS) ? null : "timeout";
}

function stateOf(entry: StoredRequest): RequestState {
  if (entry.answer !== null) return entry.answer.status === ANSWER_STATUS.REFUSED ? "refused" : "done";
  return entry.expired === null ? "waiting" : "expired";
}

export function createQueue(options: QueueOptions): RequestQueue {
  const { dir } = options;
  const writeExpired = options.writeExpired === true;
  const alive = options.pidAlive ?? pidAlive;
  const store = createStore({ dir });
  const log =
    options.log ??
    ((line: string) => {
      try {
        createHelperLog({ dir })(line);
      } catch {
        return;
      }
    });
  const file = createRequestFile({ dir, log, readFile: options.readFile });
  const unwritten = new Set<string>();

  function readSession(id: string): SessionRead | null {
    try {
      return store.read(id);
    } catch {
      return null;
    }
  }

  function listening(sessionId: string, nowMs: number): boolean {
    const bootedAtMs = options.bootedAtMs ?? nowMs - os.uptime() * 1000;
    return isListening(store, sessionId, nowMs, bootedAtMs, alive);
  }

  function goneAt(sessionId: string, nowMs: number): Gone {
    if (readSession(sessionId)?.closed_at) return "closed";
    return listening(sessionId, nowMs) ? null : "quiet";
  }

  function record(line: ExpiryLine): void {
    try {
      file.append(line);
    } catch (error) {
      if (unwritten.has(line.id)) return;
      unwritten.add(line.id);
      log("catalog-requests.jsonl: could not record an expiry: " + (error instanceof Error ? error.message : String(error)));
    }
  }

  function resolve(nowMs: number): Resolved[] {
    const stored = file.read();
    const attach = readAttach(dir);
    const asked = new Map<string, Gone>();
    const goneOnce = (sessionId: string): Gone => {
      let known = asked.get(sessionId);
      if (known === undefined) {
        known = goneAt(sessionId, nowMs);
        asked.set(sessionId, known);
      }
      return known;
    };
    return stored.map((entry) => {
      if (entry.answer !== null || entry.expired !== null) return { ...entry, state: stateOf(entry) };
      const reason = expiryOf(entry.request, nowMs, attach, () => goneOnce(entry.request.for));
      if (reason === null) return { ...entry, state: "waiting" };
      const expired: ExpiryLine = { id: entry.request.id, expired_at: new Date(nowMs).toISOString(), reason };
      if (writeExpired) record(expired);
      return { ...entry, expired, state: "expired" };
    });
  }

  function pending(nowMs: number): RequestLine[] {
    return resolve(nowMs)
      .filter((entry) => entry.state === "waiting")
      .map((entry) => entry.request);
  }

  function found(requestId: unknown, nowMs: number): Resolved | undefined {
    return resolve(nowMs).find((entry) => entry.request.id === requestId);
  }

  function append(input: NewRequest, nowMs: number): Appended {
    const { action, review, session, for: forWhom } = input;
    if (!isHandOver(action)) {
      return { ok: false, code: "BAD_REQUEST", message: "action must be one of " + ACTIONS.join(", ") };
    }
    const unsafe = (name: string): Appended => ({ ok: false, code: "BAD_REQUEST", message: name + " must be a safe id" });
    if (!isSafeId(review)) return unsafe("review");
    if (!isSafeId(session)) return unsafe("session");
    if (!isSafeId(forWhom)) return unsafe("for");
    const open = pending(nowMs);
    if (open.some((request) => request.review === review)) return { ok: false, code: "PROTO_REQUEST_PENDING" };
    if (open.length >= CATALOG.QUEUE_CAP) return { ok: false, code: "PROTO_QUEUE_FULL" };
    const request: RequestLine = {
      id: "cq_" + crypto.randomBytes(8).toString("hex"),
      at: new Date(nowMs).toISOString(),
      action,
      review,
      session,
      for: forWhom
    };
    file.append(request);
    return { ok: true, request };
  }

  function answer(input: NewAnswer, nowMs: number): Answered {
    const { id, by, status } = input;
    if (!isAnswerStatus(status)) return { ok: false, reason: "bad_status" };
    const text = typeof input.text === "string" ? input.text : "";
    if (Array.from(text).length > CATALOG.ANSWER_TEXT_MAX) return { ok: false, reason: "too_long" };
    const entry = file.read().find((stored) => stored.request.id === id);
    if (entry === undefined) return { ok: false, reason: "unknown" };
    const { request } = entry;
    if (request.for !== by) return { ok: false, reason: "not_for", request };
    if (entry.answer !== null) return { ok: false, reason: "answered", request, first: entry.answer };
    const line: AnswerLine = { id: request.id, answered_at: new Date(nowMs).toISOString(), by: request.for, status, text };
    file.append(line);
    return { ok: true, answer: line, request };
  }

  function confirms(requestId: unknown, sessionId: string, nowMs: number): boolean {
    if (!isSafeId(requestId)) return false;
    const entry = found(requestId, nowMs);
    if (entry?.request.session !== sessionId) return false;
    if (entry.state === "waiting") return true;
    const { request } = entry;
    if (request.for !== LAUNCHER_FOR || entry.state !== "done") return false;
    return within(request.at, nowMs, CATALOG.REQUEST_EXPIRY_MS);
  }

  function requestsAt(nowMs: number): RequestLookup {
    const latest = new Map(resolve(nowMs).map((entry) => [entry.request.review, entry]));
    const names = new Map<string, string>();

    function nameOf(sessionId: string): string {
      if (sessionId === LAUNCHER_FOR) return LAUNCHER_NAME;
      const name = names.get(sessionId) ?? cleanName(readSession(sessionId)?.name) ?? sessionId;
      names.set(sessionId, name);
      return name;
    }

    return (reviewId) => {
      const entry = latest.get(reviewId);
      if (entry === undefined) return null;
      const { request, answer: answered, expired } = entry;
      const endedAt = answered?.answered_at ?? expired?.expired_at;
      if (endedAt !== undefined) {
        const then = Date.parse(endedAt);
        if (!Number.isNaN(then) && nowMs - then >= CATALOG.ANSWER_SHOWN_MS) return null;
      }
      return {
        id: request.id,
        action: request.action,
        at: request.at,
        state: entry.state,
        by_name: nameOf(answered?.by ?? request.for),
        text: answered?.text ?? null,
        answered_at: answered?.answered_at ?? null,
        reason: answered === null ? (expired?.reason ?? null) : null
      };
    };
  }

  function readAttached(nowMs: number): AttachedNow | null {
    const attach = readAttach(dir);
    if (attach === null) return null;
    const session = readSession(attach.session);
    if (session === null || session.synthetic === true) return null;
    return {
      session: attach.session,
      name: cleanName(session.name),
      at: attach.at,
      watching: listening(attach.session, nowMs),
      closed: Boolean(session.closed_at)
    };
  }

  return {
    append,
    answer,
    confirms,
    pending,
    pendingFor: (sessionId, nowMs) => pending(nowMs).filter((request) => request.for === sessionId),
    requestFor: (reviewId, nowMs) => requestsAt(nowMs)(reviewId),
    requestsAt,
    readAttached
  };
}
