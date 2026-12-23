/*
 * read-when: Changing the per-request checks the helper runs, or when a request is refused and you need to know which check refused it.
 */

import crypto from "node:crypto";
import { statusFor } from "../../contract/error-body.ts";
import { HEADER } from "../../contract/headers.ts";
import { CHECK, checkRequest, headerValue, originRegistered, refusal, textOf } from "../../contract/request-checks.ts";
import type { CheckName, CheckRefusal, CheckResult, RequestHeaders, ReviewAuthConfig } from "../../contract/request-checks.ts";
import { AUTH, route } from "../../contract/routes.ts";
import type { ReviewRouteName, RouteName } from "../../contract/routes.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { createNoteOnce, REFUSAL_REPEATS } from "../store/helper-log.ts";
import type { HelperLog } from "../store/helper-log.ts";
import { checkCatalogRequest } from "./catalog-check.ts";
import type { CatalogCredentials } from "./catalog-check.ts";
import { checkProofRequest, createNonceCache } from "./proof.ts";
import { checkSiteRequest } from "./site-check.ts";

const FIELD_MAX = 200;
const REFUSALS_FULL = "further refusals are not logged until the helper restarts";

export interface AuthRequest {
  readonly routeName: RouteName;
  readonly headers: RequestHeaders;
  readonly review?: string | null | undefined;
  readonly method?: string | undefined;
  readonly path?: string | undefined;
  readonly requestId?: string | null | undefined;
  readonly target?: string | undefined;
  readonly body?: Uint8Array | null | undefined;
  readonly headersOnly?: boolean | undefined;
}

export interface AuthRefusal {
  readonly ok: false;
  readonly check: CheckName | null;
  readonly code: string;
  readonly log: string | null;
  readonly status: number;
}

export type AuthAnswer = Extract<CheckResult, { readonly ok: true }> | AuthRefusal;

export interface KnownReviews {
  ensureKnown(review: string | null | undefined): unknown;
  configOf(review: string | null | undefined): ReviewAuthConfig | null;
}

export interface AuthOptions {
  readonly log: HelperLog;
  readonly reviews: KnownReviews;
  readonly catalog?: CatalogCredentials | null | undefined;
  readonly cliSecret?: (() => string | null) | undefined;
  readonly siteOriginAllowed?: ((review: string | null | undefined, origin: string) => boolean) | undefined;
  readonly now?: (() => number) | undefined;
}

export interface RefusedRequest {
  readonly routeName?: string | undefined;
  readonly path?: string | undefined;
  readonly requestId?: string | null | undefined;
}

export interface Auth {
  check(request: AuthRequest): AuthAnswer;
  addressKnown(review: string | null | undefined, origin: string): boolean;
  refuse(request: RefusedRequest, code: string, detail?: string): AuthRefusal;
}

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new Error("createAuth: " + name + " is required");
  return value;
}

function field(value: string | null | undefined): string {
  return JSON.stringify((value ?? "-").slice(0, FIELD_MAX));
}

function originOf(headers: RequestHeaders): string {
  const origin = textOf(headerValue(headers, HEADER.ORIGIN));
  return origin === null || origin === "" ? "none" : origin;
}

function headerKey(headers: RequestHeaders): string {
  return Object.keys(headers)
    .sort()
    .map((name) => name + "=" + String(headers[name]))
    .join("\u0000");
}

export function createAuth(options: AuthOptions): Auth {
  const log = required(options.log, "log");
  const reviews = required(options.reviews, "reviews");
  const now = options.now ?? Date.now;
  const secret = (): string | null => options.cliSecret?.() ?? null;
  const proofNonces = createNonceCache();
  const proofNotBefore = now();
  const refusals = createNoteOnce(log, REFUSALS_FULL, { repeats: REFUSAL_REPEATS });

  function refused(request: AuthRequest, result: CheckRefusal): AuthRefusal {
    const what = field((request.method || "-") + " " + (request.path || request.routeName));
    const from = field(originOf(request.headers));
    const same = [result.log, what, from, headerKey(request.headers)].join("\u0000");
    refusals.say(
      crypto.createHash("sha256").update(same).digest("hex"),
      result.log + " [request " + field(request.requestId) + ", " + what + ", origin " + from + "]"
    );
    return { ok: false, check: result.check, code: result.code, log: result.log, status: statusFor(result.code) };
  }

  function answer(request: AuthRequest, result: Extract<CheckResult, { readonly ok: true }> | CheckRefusal): AuthAnswer {
    return result.ok ? result : refused(request, result);
  }

  function checkPage(routeName: ReviewRouteName, request: AuthRequest): CheckResult {
    reviews.ensureKnown(request.review);
    const result = checkRequest({ routeName, headers: request.headers, review: request.review }, reviews.configOf(request.review));
    if (!result.ok && result.check === CHECK.ORIGIN) {
      const origin = headerValue(request.headers, HEADER.ORIGIN);
      const review = request.review;
      if (typeof origin === "string" && isSafeId(review) && options.siteOriginAllowed?.(review, origin) === true) {
        return { ok: true, review, origin };
      }
    }
    return result;
  }

  function checkReview(routeName: ReviewRouteName, request: AuthRequest): AuthAnswer {
    const result = checkPage(routeName, request);
    const site = headerValue(request.headers, HEADER.SEC_FETCH_SITE);
    if (result.ok && "refuse_browser" in route(routeName) && site !== undefined) {
      return refused(request, refusal(routeName, CHECK.SEC_FETCH_SITE, textOf(site) ?? "none"));
    }
    return answer(request, result);
  }

  return {
    check(request) {
      const found = route(request.routeName);
      switch (found.auth) {
        case AUTH.CATALOG_TOKEN:
          return answer(request, checkCatalogRequest({ routeName: found.name, headers: request.headers }, options.catalog ?? null));
        case AUTH.CLI_PROOF:
          return answer(
            request,
            checkProofRequest({ ...request, routeName: found.name }, secret(), now(), proofNonces, proofNotBefore)
          );
        case AUTH.CLI_SECRET:
          return answer(request, checkSiteRequest({ routeName: found.name, headers: request.headers }, secret()));
        case AUTH.NONE:
        case AUTH.REVIEW_TOKEN:
          return checkReview(found.name, request);
      }
    },
    addressKnown(review, origin) {
      return originRegistered(reviews.configOf(review), review, origin) || options.siteOriginAllowed?.(review, origin) === true;
    },
    refuse(request, code, detail) {
      const who = field(request.routeName || request.path || "-");
      const why = detail === undefined || detail === "" ? "" : " (" + field(detail) + ")";
      log.helperLog("refused " + who + ": " + code + why + " [request " + field(request.requestId) + "]");
      return { ok: false, check: null, code, status: statusFor(code), log: null };
    }
  };
}
