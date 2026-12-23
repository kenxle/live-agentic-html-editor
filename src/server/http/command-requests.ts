/*
 * read-when: Changing how site.bind or review.retire is read, checked and answered.
 */

import { errorBody, statusFor } from "../../contract/error-body.ts";
import type { SiteRouteName } from "../../contract/routes.ts";
import { sendJson } from "./answers.ts";
import { BODY_MAX_BYTES } from "./bodies.ts";
import { handlerFor } from "./routes.ts";
import type { Outcome } from "./route-types.ts";
import { refusalBody, logFault, parsedBody, queryOf, tooLargeBody } from "./server-request.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export async function answerCommandRoute(parts: RequestParts, request: ServerRequest, routeName: SiteRouteName): Promise<void> {
  const { req, res, url, requestId } = request;
  const read = await parts.bodies.of(req, BODY_MAX_BYTES);
  if (read.state === "too-large") {
    const tooLarge = tooLargeBody(parts, routeName, requestId);
    sendJson(res, { status: statusFor("PROTO_TOO_LARGE"), body: tooLarge, origin: null, requestId });
    return;
  }
  const body = read.state === "read" ? parsedBody(read.bytes) : null;

  const checked = parts.auth.check({ routeName, headers: req.headers, review: null, method: req.method, path: url.pathname, requestId });
  if (!checked.ok) {
    sendJson(res, { status: checked.status, body: refusalBody(checked.code, requestId, { check: checked.check }), origin: null, requestId });
    return;
  }
  let outcome: Outcome;
  try {
    outcome = await handlerFor(routeName)(
      { routeName, review: null, origin: null, query: queryOf(url), body, requestId },
      parts.deps
    );
  } catch (error) {
    logFault(parts, routeName, requestId, error);
    sendJson(res, { status: 500, body: errorBody("PROTO_SERVER_ERROR", null, requestId, null), origin: null, requestId });
    return;
  }
  const answer = "error" in outcome ? refusalBody(outcome.error.code, requestId, { detail: outcome.error.detail }) : "body" in outcome ? outcome.body : null;
  sendJson(res, { status: outcome.status, body: answer, origin: null, requestId });
}
