/*
 * read-when: Changing how the menu bar app's signed requests are checked or its answers signed.
 */

import crypto from "node:crypto";
import { hostAllowed } from "../../contract/server-address.ts";
import { HEADER, PROOF } from "../../contract/headers.ts";
import { CHECK, headerValue, refusal, textOf } from "../../contract/request-checks.ts";
import type { CheckName, CheckRefusal, RequestHeaders } from "../../contract/request-checks.ts";
import { route } from "../../contract/routes.ts";
import type { SummaryRouteName } from "../../contract/routes.ts";
import { PASSED, refuseUnlessJson, sameSecret } from "./check-parts.ts";
import type { Passed } from "./check-parts.ts";

const BROWSER_HEADERS = [HEADER.SEC_FETCH_SITE, HEADER.SEC_FETCH_MODE, HEADER.SEC_FETCH_DEST] as const;

export function sha256Hex(bytes: string | Uint8Array | null | undefined): string {
  return crypto.createHash("sha256").update(bytes ?? "").digest("hex");
}

export function hmacHex(secret: string, text: string): string {
  return crypto.createHmac("sha256", Buffer.from(secret, "utf8")).update(text, "utf8").digest("hex");
}

export function proofSignedString(method: string, target: string, ts: string, nonce: string, bodySha256: string): string {
  return [PROOF.REQUEST_PREFIX, method, target, ts, nonce, bodySha256].join("\n");
}

export function replySignedString(nonce: string, status: number, bodySha256: string): string {
  return [PROOF.REPLY_PREFIX, nonce, String(status), bodySha256].join("\n");
}

export function replyProof(secret: string, nonce: string, status: number, bodyBytes: Uint8Array): string {
  return hmacHex(secret, replySignedString(nonce, status, sha256Hex(bodyBytes)));
}

export interface NonceCache {
  seen(nonce: string, nowMs: number): boolean;
  add(nonce: string, tsMs: number): void;
}

export function createNonceCache(): NonceCache {
  const held = new Map<string, number>();
  return {
    seen(nonce, nowMs) {
      for (const [key, until] of held) {
        if (until < nowMs) held.delete(key);
      }
      return held.has(nonce);
    },
    add(nonce, tsMs) {
      held.set(nonce, tsMs + PROOF.WINDOW_MS);
    }
  };
}

export interface ProofRequest {
  readonly routeName: SummaryRouteName;
  readonly headers: RequestHeaders;
  readonly method?: string | undefined;
  readonly target?: string | undefined;
  readonly body?: Uint8Array | null | undefined;
  readonly headersOnly?: boolean | undefined;
}

export function checkProofRequest(
  request: ProofRequest,
  secret?: string | null,
  nowMs?: number,
  nonces?: NonceCache,
  notBeforeMs?: number
): Passed | CheckRefusal {
  const found = route(request.routeName);
  const headers = request.headers;
  const refuse = (name: CheckName, detail: string): CheckRefusal => refusal(found.name, name, detail);

  const host = headerValue(headers, HEADER.HOST);
  if (!hostAllowed(host)) return refuse(CHECK.HOST, textOf(host) ?? "null");

  const browser = BROWSER_HEADERS.find((name) => headerValue(headers, name) !== undefined);
  if (browser !== undefined) return refuse(CHECK.SEC_FETCH, browser + " is a browser's");

  const origin = textOf(headerValue(headers, HEADER.ORIGIN));
  if ("refuse_origin" in found && origin !== null) return refuse(CHECK.ORIGIN, origin.slice(0, 200));

  if (headerValue(headers, HEADER.CLI_SECRET) !== undefined) return refuse(CHECK.PROOF, "the raw secret is refused here");

  if (found.mutating) {
    const notJson = refuseUnlessJson(found.name, headers);
    if (notJson !== null) return notJson;
  }

  if (request.headersOnly === true) return PASSED;

  const ts = headerValue(headers, HEADER.PROOF_TS);
  const nonce = headerValue(headers, HEADER.PROOF_NONCE);
  const mac = headerValue(headers, HEADER.PROOF);
  if (
    typeof ts !== "string" || !PROOF.TS_PATTERN.test(ts) ||
    typeof nonce !== "string" || !PROOF.NONCE_PATTERN.test(nonce) ||
    typeof mac !== "string" || !PROOF.MAC_PATTERN.test(mac)
  ) {
    return refuse(CHECK.PROOF, "no proof");
  }
  if (typeof secret !== "string" || secret === "") return refuse(CHECK.PROOF, "no cli-secret to check against");

  const tsMs = Number(ts);
  if (notBeforeMs !== undefined && tsMs < notBeforeMs) return refuse(CHECK.PROOF, "signed before the helper started");
  if (nowMs === undefined || Math.abs(nowMs - tsMs) > PROOF.WINDOW_MS) return refuse(CHECK.PROOF, "outside the window");

  const signed = proofSignedString(String(request.method), String(request.target), ts, nonce, sha256Hex(request.body));
  if (!sameSecret(mac, hmacHex(secret, signed))) return refuse(CHECK.PROOF, "the signature does not check");

  if (nonces === undefined) throw new Error("checkProofRequest: a nonce list is required to pass a signed request");
  if (nonces.seen(nonce, nowMs)) return refuse(CHECK.PROOF, "a nonce already used");
  nonces.add(nonce, tsMs);
  return PASSED;
}
