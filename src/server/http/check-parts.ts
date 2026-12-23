/*
 * read-when: Changing how a presented secret is compared, or how a request is asked to be JSON.
 */

import crypto from "node:crypto";
import { HEADER, JSON_CONTENT_TYPE } from "../../contract/headers.ts";
import { CHECK, headerValue, refusal, textOf } from "../../contract/request-checks.ts";
import type { CheckRefusal, HeaderValue, RequestHeaders } from "../../contract/request-checks.ts";

export interface Passed {
  readonly ok: true;
  readonly review: null;
  readonly origin: null;
}

export const PASSED: Passed = { ok: true, review: null, origin: null };

export function sameSecret(presented: HeaderValue, expected: string | null | undefined): boolean {
  if (typeof presented !== "string" || presented === "" || typeof expected !== "string" || expected === "") return false;
  const sent = Buffer.from(presented, "utf8");
  const held = Buffer.from(expected, "utf8");
  return sent.length === held.length && crypto.timingSafeEqual(sent, held);
}

export function refuseUnlessJson(routeName: string, headers: RequestHeaders): CheckRefusal | null {
  const [mediaType = ""] = (textOf(headerValue(headers, HEADER.CONTENT_TYPE)) ?? "").split(";");
  const type = mediaType.trim().toLowerCase();
  if (type === JSON_CONTENT_TYPE) return null;
  return refusal(routeName, CHECK.CONTENT_TYPE, type === "" ? "none" : type);
}
