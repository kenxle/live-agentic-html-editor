/*
 * read-when: Changing the headers of the server's answers, or which answers a page may read.
 */

import type { ServerResponse } from "node:http";
import { HEADER, JSON_CONTENT_TYPE } from "../../contract/headers.ts";
import { securityHeaders } from "../library/page.ts";
import { replyProof } from "./proof.ts";

export interface JsonAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly origin: string | null;
  readonly requestId: string | null;
}

export interface SignedAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly nonce: string;
  readonly requestId: string;
}

export interface Script {
  readonly contentType: string;
  readonly text: string;
}

const PREFLIGHT_HEADERS = [HEADER.CONTENT_TYPE, HEADER.CLIENT, HEADER.TOKEN].join(",");

function textOf(body: unknown): string {
  return body === null || body === undefined ? "" : JSON.stringify(body);
}

export function sendJson(res: ServerResponse, answer: JsonAnswer): void {
  const headers: Record<string, string> = {
    "Content-Type": JSON_CONTENT_TYPE,
    "Cache-Control": "no-store",
    Vary: "Origin"
  };
  if (answer.requestId !== null) headers[HEADER.REQUEST_ID] = answer.requestId;
  if (answer.origin !== null && answer.origin !== "") headers["Access-Control-Allow-Origin"] = answer.origin;
  res.writeHead(answer.status, headers);
  res.end(textOf(answer.body));
}

export function sendScript(res: ServerResponse, status: number, script: Script, requestId: string): void {
  res.writeHead(status, {
    "Content-Type": script.contentType,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    [HEADER.REQUEST_ID]: requestId
  });
  res.end(script.text);
}

export function sendLibraryBytes(
  res: ServerResponse,
  status: number,
  contentType: string,
  bytes: Buffer | string,
  requestId: string
): void {
  res.writeHead(status, { ...securityHeaders(), "Content-Type": contentType, [HEADER.REQUEST_ID]: requestId });
  res.end(bytes);
}

export function sendLibraryJson(res: ServerResponse, status: number, body: unknown, requestId: string): void {
  sendLibraryBytes(res, status, JSON_CONTENT_TYPE, textOf(body), requestId);
}

export function sendSigned(res: ServerResponse, answer: SignedAnswer, secret: string | null): void {
  const bytes = Buffer.from(JSON.stringify(answer.body), "utf8");
  const headers: Record<string, string> = {
    "Content-Type": JSON_CONTENT_TYPE,
    "Cache-Control": "no-store",
    [HEADER.REQUEST_ID]: answer.requestId
  };
  if (secret !== null) headers[HEADER.PROOF_REPLY] = replyProof(secret, answer.nonce, answer.status, bytes);
  res.writeHead(answer.status, headers);
  res.end(bytes);
}

export function sendPreflight(res: ServerResponse, origin: string): void {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": PREFLIGHT_HEADERS,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin"
  });
  res.end();
}
