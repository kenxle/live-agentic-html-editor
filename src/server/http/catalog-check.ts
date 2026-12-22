/*
 * read-when: Changing which checks a Library request must pass, the Library token, or why the Library answered a refusal.
 */

import crypto from "node:crypto";
import { CLIENT_CATALOG, HEADER } from "../../contract/headers.ts";
import { CHECK, headerValue, refusal, textOf } from "../../contract/request-checks.ts";
import type { CheckName, CheckRefusal, HeaderValue, RequestHeaders } from "../../contract/request-checks.ts";
import { route } from "../../contract/routes.ts";
import type { CatalogChecks, CatalogRouteName } from "../../contract/routes.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import { PASSED, refuseUnlessJson, sameSecret } from "./check-parts.ts";
import type { Passed } from "./check-parts.ts";

export interface CatalogCredentials {
  readonly token: string;
  readonly port: number | null;
  readonly pagesPort: number | null;
}

export interface CatalogState extends CatalogCredentials {
  port: number | null;
  pagesPort: number | null;
  markSeen(now: Date | number | string): void;
  seenAt(): string | null;
}

export function createCatalogState(): CatalogState {
  let seenAt: string | null = null;
  return {
    token: crypto.randomBytes(32).toString("hex"),
    port: null,
    pagesPort: null,
    markSeen(now) {
      seenAt = new Date(now).toISOString();
    },
    seenAt: () => seenAt
  };
}

export interface CatalogRequest {
  readonly routeName: CatalogRouteName;
  readonly headers: RequestHeaders;
}

function answersTo(host: string, catalog: CatalogCredentials | null): boolean {
  const port = catalog?.port;
  const lower = host.toLowerCase();
  if (typeof port === "number" && (lower === "127.0.0.1:" + String(port) || lower === "localhost:" + String(port))) return true;
  const pagesPort = catalog?.pagesPort;
  const library = PAGES.LIBRARY_NAME + "." + PAGES.SUFFIX;
  return typeof pagesPort === "number" && (host === library + ":" + String(pagesPort) || host === library);
}

function fetchSiteAllowed(site: HeaderValue, checks: CatalogChecks, headers: RequestHeaders): boolean {
  if (typeof site === "string" && checks.sec_fetch_site.some((allowed) => allowed === site)) return true;
  if (checks.top_level_navigation !== true) return false;
  const mode = headerValue(headers, HEADER.SEC_FETCH_MODE);
  const dest = headerValue(headers, HEADER.SEC_FETCH_DEST);
  const navigation = mode === "navigate" && dest === "document";
  const noMetadata = site === undefined && mode === undefined && dest === undefined;
  return navigation || noMetadata;
}

function named(value: HeaderValue): string {
  const text = textOf(value);
  return text === null || text === "" ? "none" : text;
}

export function checkCatalogRequest(request: CatalogRequest, catalog: CatalogCredentials | null): Passed | CheckRefusal {
  const found = route(request.routeName);
  const checks: CatalogChecks = found.checks;
  const headers = request.headers;
  const refuse = (name: CheckName, detail: string | null): CheckRefusal => refusal(found.name, name, detail);

  const host = headerValue(headers, HEADER.HOST);
  if (typeof host !== "string" || !answersTo(host, catalog)) return refuse(CHECK.HOST, textOf(host) ?? "null");

  const site = headerValue(headers, HEADER.SEC_FETCH_SITE);
  if (!fetchSiteAllowed(site, checks, headers)) return refuse(CHECK.SEC_FETCH_SITE, named(site));

  if (checks.token && headerValue(headers, HEADER.CLIENT) !== CLIENT_CATALOG) return refuse(CHECK.CUSTOM_HEADER, null);

  if (checks.json_body) {
    const notJson = refuseUnlessJson(found.name, headers);
    if (notJson !== null) return notJson;
  }

  if (checks.token && !sameSecret(headerValue(headers, HEADER.TOKEN), catalog?.token)) return refuse(CHECK.TOKEN, null);

  if (checks.origin === "exact") {
    const origin = headerValue(headers, HEADER.ORIGIN);
    if (origin !== "http://" + host) return refuse(CHECK.ORIGIN, named(origin));
  }

  return PASSED;
}
