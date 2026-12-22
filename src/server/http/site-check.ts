/*
 * read-when: Changing which checks site.bind and review.retire must pass, or why a lahe command was refused by one.
 */

import { CLIENT_CLI, HEADER } from "../../contract/headers.ts";
import { hostAllowed } from "../../contract/helper-address.ts";
import { CHECK, headerValue, refusal, textOf } from "../../contract/request-checks.ts";
import type { CheckName, CheckRefusal, RequestHeaders } from "../../contract/request-checks.ts";
import { route } from "../../contract/routes.ts";
import type { SiteRouteName } from "../../contract/routes.ts";
import { PASSED, refuseUnlessJson, sameSecret } from "./check-parts.ts";
import type { Passed } from "./check-parts.ts";

export interface SiteRequest {
  readonly routeName: SiteRouteName;
  readonly headers: RequestHeaders;
}

export function checkSiteRequest(request: SiteRequest, secret: string | null): Passed | CheckRefusal {
  const { name } = route(request.routeName);
  const headers = request.headers;
  const refuse = (check: CheckName, detail: string | null): CheckRefusal => refusal(name, check, detail);

  const host = headerValue(headers, HEADER.HOST);
  if (!hostAllowed(host)) return refuse(CHECK.HOST, textOf(host) ?? "null");

  const origin = textOf(headerValue(headers, HEADER.ORIGIN));
  if (origin !== null) return refuse(CHECK.ORIGIN, origin.slice(0, 200));

  if (headerValue(headers, HEADER.CLIENT) !== CLIENT_CLI) return refuse(CHECK.CUSTOM_HEADER, null);

  const notJson = refuseUnlessJson(name, headers);
  if (notJson !== null) return notJson;

  if (!sameSecret(headerValue(headers, HEADER.CLI_SECRET), secret)) return refuse(CHECK.TOKEN, null);

  return PASSED;
}
