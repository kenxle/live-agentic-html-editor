/*
 * read-when: Changing how a command signs a request with the CLI secret, or checks that the answer is the server's.
 */

import crypto from "node:crypto";
import http from "node:http";
import { HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import type { StatusAnswer, StatusReview } from "../../contract/status-answer.ts";
import { hmacHex, proofSignedString, replyProof, sha256Hex } from "../../server/http/proof.ts";
import { readCliSecret } from "../../server/sites/cli-secret.ts";
import { LIMITS } from "./ask-server.ts";

function textOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isStatusReview(value: unknown): value is StatusReview {
  return (
    isJsonObject(value) &&
    typeof value["id"] === "string" &&
    typeof value["session"] === "string" &&
    typeof value["ready"] === "number" &&
    typeof value["drafts"] === "number" &&
    textOrNull(value["page_last_seen_at"]) &&
    textOrNull(value["last_heal_at"])
  );
}

function answerIn(value: unknown): StatusAnswer | null {
  if (!isJsonObject(value)) return null;
  const { complete, reviews } = value;
  if (typeof complete !== "boolean" || !Array.isArray(reviews)) return null;
  return reviews.every(isStatusReview) ? { complete, reviews } : null;
}

const ANSWER_MAX_BYTES = 64 * 1024 * 1024;

interface Answer {
  readonly status: number;
  readonly proof: string | string[] | undefined;
  readonly bytes: Buffer;
}

function get(port: number, target: string, headers: Record<string, string>): Promise<Answer | null> {
  return new Promise((resolve) => {
    const asking = http.get(
      { host: DEFAULT_HOST, port, path: target, headers, agent: false, signal: AbortSignal.timeout(LIMITS.tryMs) },
      (answer) => {
        const parts: Buffer[] = [];
        let size = 0;
        answer.on("data", (part: Buffer) => {
          size += part.length;
          if (size > ANSWER_MAX_BYTES) asking.destroy();
          else parts.push(part);
        });
        answer.on("error", () => {
          resolve(null);
        });
        answer.on("end", () => {
          resolve({ status: answer.statusCode ?? 0, proof: answer.headers[HEADER.PROOF_REPLY], bytes: Buffer.concat(parts) });
        });
      }
    );
    asking.on("error", () => {
      resolve(null);
    });
  });
}

export async function askStatus(dir: string, port: number, session: string | null): Promise<StatusAnswer | null> {
  const secret = readCliSecret(dir);
  if (secret === null) return null;
  const { method, path } = route("status.read");
  const target = path + (session === null ? "" : "?session=" + encodeURIComponent(session));
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(16).toString("hex");
  const mac = hmacHex(secret, proofSignedString(method, target, ts, nonce, sha256Hex("")));
  const answer = await get(port, target, { [HEADER.PROOF_TS]: ts, [HEADER.PROOF_NONCE]: nonce, [HEADER.PROOF]: mac });
  if (answer?.status !== 200 || answer.proof !== replyProof(secret, nonce, 200, answer.bytes)) return null;
  try {
    return answerIn(JSON.parse(answer.bytes.toString("utf8")));
  } catch {
    return null;
  }
}
