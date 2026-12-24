/*
 * read-when: Changing how a command sends the running server a request and tries again, or when it says that the server did not confirm something.
 */

import http from "node:http";
import path from "node:path";
import { CLIENT_CLI, HEADER, JSON_CONTENT_TYPE } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import type { RouteName } from "../../contract/routes.ts";
import { createHelperLog } from "../../server/store/helper-log.ts";
import { RESCAN_INTERVAL_MS } from "../../server/store/review-shelf.ts";

export const LIMITS: { tryMs: number; totalMs: number; startingMs: number; identifyMs: number } = {
  tryMs: 4000,
  totalMs: 12000,
  startingMs: 120000,
  identifyMs: 20000
};

const FIRST_PAUSE_MS = 250;
const MAX_PAUSE_MS = 2000;
const UNKNOWN_REVIEW_PAUSE_MS = RESCAN_INTERVAL_MS + 100;
const HEALTH_MAX_BYTES = 65_536;
export const ANSWER_MAX_BYTES = 67_108_864;
const NOBODY_LISTENS = "ECONNREFUSED";
const TIMED_OUT = "TIMEOUT";
const CUT_SHORT = "HPE_INVALID_EOF_STATE";
const NOTHING: JsonObject = {};

export interface OneRequest {
  readonly port: number;
  readonly route: RouteName;
  readonly query?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: unknown;
}
export interface Question extends OneRequest {
  readonly dir: string;
  readonly about: string;
  readonly session?: string | null | undefined;
  readonly totalMs?: number | undefined;
  readonly anyAnswer?: boolean | undefined;
  readonly proof?: (() => Promise<Asked | null>) | undefined;
}
export type OneAnswer =
  | { readonly state: "answer"; readonly status: number; readonly body: unknown }
  | { readonly state: "not-http"; readonly why: string }
  | { readonly state: "nobody" }
  | { readonly state: "silent"; readonly why: string };
export type Asked =
  | { readonly state: "answered"; readonly body: unknown }
  | { readonly state: "refused"; readonly status: number | null; readonly code: string | null; readonly why: string }
  | { readonly state: "nobody" }
  | { readonly state: "silent"; readonly why: string };

export interface Patience {
  silent: string | null;
  ask<T>(read: (signal: AbortSignal) => Promise<T>): Promise<T | null>;
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function caller(session?: string | null): string {
  const entry = path.basename(process.argv[1] ?? "") === "lahe.js";
  const word = process.argv[2] ?? "";
  const command = entry && /^[a-z]+$/.test(word) ? " " + word : "";
  const who = session === null || session === undefined || session === "" ? "" : ", agent session " + session;
  return "`lahe" + command + "` (pid " + String(process.pid) + who + ")";
}

export function note(dir: string, line: string): void {
  try {
    createHelperLog({ dir })(line);
  } catch {
    return;
  }
}

function codeOf(error: Error): string {
  return "code" in error && typeof error.code === "string" ? error.code : error.message;
}

function failedBy(error: Error): OneAnswer {
  const why = codeOf(error);
  if (why === NOBODY_LISTENS) return { state: "nobody" };
  return { state: why.startsWith("HPE_") && why !== CUT_SHORT ? "not-http" : "silent", why };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function askOnce(request: OneRequest, timeoutMs: number): Promise<OneAnswer> {
  return new Promise((resolve) => {
    const to = route(request.route);
    const payload = request.body === undefined ? null : Buffer.from(JSON.stringify(request.body));
    const maxBytes = request.route === "health" ? HEALTH_MAX_BYTES : ANSWER_MAX_BYTES;
    const finish = (answer: OneAnswer): void => {
      clearTimeout(timer);
      resolve(answer);
    };
    const asking = http.request(
      {
        host: DEFAULT_HOST,
        port: request.port,
        method: to.method,
        path: to.path + (request.query ?? ""),
        headers: {
          ...request.headers,
          [HEADER.CLIENT]: CLIENT_CLI,
          ...(payload !== null && { [HEADER.CONTENT_TYPE]: JSON_CONTENT_TYPE, "content-length": payload.length })
        },
        agent: false
      },
      (answer) => {
        const status = answer.statusCode ?? 0;
        const parts: Buffer[] = [];
        let bytes = 0;
        answer.on("data", (part: Buffer) => {
          bytes += part.length;
          if (bytes <= maxBytes) {
            parts.push(part);
            return;
          }
          finish({ state: "answer", status, body: null });
          asking.destroy();
        });
        answer.on("error", (error) => {
          finish(failedBy(error));
        });
        answer.on("end", () => {
          finish({ state: "answer", status, body: parsed(Buffer.concat(parts).toString("utf8")) });
        });
      }
    );
    const timer = setTimeout(() => {
      finish({ state: "silent", why: TIMED_OUT });
      asking.destroy();
    }, timeoutMs);
    asking.on("error", (error) => {
      finish(failedBy(error));
    });
    asking.end(payload ?? undefined);
  });
}

function errorOf(body: unknown): JsonObject {
  const error = isJsonObject(body) ? body["error"] : null;
  return isJsonObject(error) ? error : NOTHING;
}

function codeIn(body: unknown): string | null {
  const code = errorOf(body)["code"];
  return typeof code === "string" && /^[A-Z_]+$/.test(code) ? code : null;
}

function reasonOf(answer: Exclude<OneAnswer, { readonly state: "nobody" }>): string {
  if (answer.state !== "answer") return answer.why;
  const code = codeIn(answer.body);
  return "status " + String(answer.status) + (code === null ? "" : " " + code);
}

function refusedBy(answer: OneAnswer, anyAnswer: boolean): Asked | null {
  if (answer.state === "not-http") return { state: "refused", status: null, code: null, why: answer.why };
  if (answer.state !== "answer" || (answer.status >= 500 && !anyAnswer)) return null;
  const code = codeIn(answer.body);
  if (code === "PROTO_UNKNOWN_REVIEW" && !anyAnswer) return null;
  const detail = errorOf(answer.body)["detail"];
  return { state: "refused", status: answer.status, code, why: typeof detail === "string" && detail !== "" ? detail : reasonOf(answer) };
}

export async function ask(question: Question): Promise<Asked> {
  const { dir, anyAnswer = false } = question;
  const label = caller(question.session) + " asked the helper for " + question.about + ": ";
  let deadline: number | null = null;
  for (let tries = 1; ; tries += 1) {
    const unproved = (await question.proof?.()) ?? null;
    if (unproved !== null) return unproved;
    deadline ??= Date.now() + (question.totalMs ?? LIMITS.totalMs);
    const began = Date.now();
    const answer = await askOnce(question, LIMITS.tryMs);
    if (answer.state === "nobody") return answer;
    if (answer.state === "answer" && answer.status === 200) {
      if (tries > 1) note(dir, label + "answered on try " + String(tries));
      return { state: "answered", body: answer.body };
    }
    const reason = reasonOf(answer);
    note(dir, label + "try " + String(tries) + " failed after " + String(Date.now() - began) + " ms: " + reason);
    const refused = refusedBy(answer, anyAnswer);
    if (refused !== null) return refused;
    const unknownReview = answer.state === "answer" && codeIn(answer.body) === "PROTO_UNKNOWN_REVIEW";
    const wait = unknownReview ? UNKNOWN_REVIEW_PAUSE_MS : Math.min(MAX_PAUSE_MS, FIRST_PAUSE_MS * 2 ** (tries - 1));
    if (Date.now() + wait >= deadline) {
      return { state: "silent", why: tries === 1 ? reason : String(tries) + " tries, the last one " + reason };
    }
    await pause(wait);
  }
}

function noAnswer(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (error.name === "TimeoutError") return TIMED_OUT;
  const code = error.cause instanceof Error ? codeOf(error.cause) : NOBODY_LISTENS;
  return code === NOBODY_LISTENS ? null : code;
}

export function createPatience(): Patience {
  let left = LIMITS.totalMs;
  const patience: Patience = {
    silent: null,
    async ask(read) {
      for (let wait = FIRST_PAUSE_MS; ; wait = Math.min(MAX_PAUSE_MS, wait * 2)) {
        const began = Date.now();
        try {
          return await read(AbortSignal.timeout(LIMITS.tryMs));
        } catch (error) {
          const why = noAnswer(error);
          if (why === null) throw error;
          left -= Date.now() - began + wait;
          if (left <= 0) {
            patience.silent = why;
            return null;
          }
        }
        await pause(wait);
      }
    }
  };
  return patience;
}
