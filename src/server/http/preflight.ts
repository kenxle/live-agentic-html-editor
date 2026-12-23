/*
 * read-when: Changing which cross-origin requests a browser may send to the server.
 */

import { errorBody, statusFor } from "../../contract/error-body.ts";
import { CHECK } from "../../contract/request-checks.ts";
import { sendJson, sendLibraryJson, sendPreflight, sendSigned } from "./answers.ts";
import { isCatalogPath, isSummaryPath } from "./route-match.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

const SHOWN_MAX = 200;

export function answerPreflight(parts: RequestParts, request: ServerRequest): void {
  const { res, url, rawPath, requestId } = request;
  const origin = request.origin === undefined || request.origin === "" ? "null" : request.origin;

  if (isSummaryPath(url.pathname)) {
    sendSigned(
      res,
      { status: statusFor("AUTH_REFUSED"), body: { error: { code: "AUTH_REFUSED", detail: "a preflight is refused" } }, nonce: "", requestId },
      parts.cliSecret()
    );
    return;
  }
  if (isCatalogPath(rawPath)) {
    parts.log.helperLog(
      "refused preflight: catalog path, origin " + JSON.stringify(origin.slice(0, SHOWN_MAX)) + " [request " + requestId + "]"
    );
    sendLibraryJson(res, statusFor("PROTO_CROSS_SITE"), errorBody("PROTO_CROSS_SITE", null, requestId, CHECK.SEC_FETCH_SITE), requestId);
    return;
  }
  if (!parts.addresses.mayAsk(origin)) {
    parts.log.helperLog("refused preflight: origin " + origin + " is registered on no review [request " + requestId + "]");
    sendJson(res, {
      status: statusFor("PROTO_FORBIDDEN_ORIGIN"),
      body: errorBody("PROTO_FORBIDDEN_ORIGIN", origin, requestId, CHECK.ORIGIN),
      origin: null,
      requestId
    });
    return;
  }
  sendPreflight(res, origin);
}
