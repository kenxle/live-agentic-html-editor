/*
 * read-when: Changing what the request handling is given: the checks, the bodies, the answers a fault gets.
 */

import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { errorBody } from "../../contract/error-body.ts";
import { canonical, isFailureName } from "../../contract/failures.ts";
import { HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import type { CheckName } from "../../contract/request-checks.ts";
import type { HelperLog } from "../store/helper-log.ts";
import type { Auth } from "./auth.ts";
import { BODY_MAX_BYTES } from "./bodies.ts";
import type { Bodies } from "./bodies.ts";
import type { PageAddresses } from "./page-addresses.ts";
import type { RouteDeps } from "./route-types.ts";

export interface ServerRequest {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly rawPath: string;
  readonly requestId: string;
  readonly origin: string | undefined;
}

export interface RequestParts {
  readonly auth: Auth;
  readonly bodies: Bodies;
  readonly addresses: PageAddresses;
  readonly deps: RouteDeps;
  readonly log: HelperLog;
  readonly cliSecret: () => string | null;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export function newRequestId(): string {
  return crypto.randomBytes(8).toString("hex");
}

export function newServerRequest(req: IncomingMessage, res: ServerResponse): ServerRequest | null {
  const rawPath = req.url ?? "";
  let url: URL;
  try {
    url = new URL(rawPath, "http://" + DEFAULT_HOST);
  } catch {
    return null;
  }
  return { req, res, url, rawPath, requestId: newRequestId(), origin: req.headers[HEADER.ORIGIN] };
}

export function parsedBody(bytes: Buffer): unknown {
  if (bytes.length === 0) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return value;
  } catch {
    return null;
  }
}

export function queryOf(url: URL): Readonly<Record<string, string>> {
  return Object.fromEntries(url.searchParams);
}

export function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function logFault(parts: RequestParts, routeName: string, requestId: string, error: unknown): void {
  parts.log.helperLog("route " + routeName + " failed: " + whyOf(error) + " [request " + requestId + "]");
}

export function refusalBody(
  code: string,
  requestId: string,
  options: { readonly detail?: string | null; readonly check?: CheckName | null } = {}
): unknown {
  const detail = options.detail ?? null;
  if (!isFailureName(code)) return { error: { code, detail } };
  return errorBody(canonical(code), detail, requestId, options.check ?? null);
}

export function tooLargeBody(parts: RequestParts, routeName: string, requestId: string): unknown {
  parts.auth.refuse({ routeName, requestId }, "PROTO_TOO_LARGE", "over " + String(BODY_MAX_BYTES) + " bytes");
  return errorBody("PROTO_TOO_LARGE", null, requestId, null);
}
