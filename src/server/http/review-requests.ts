/*
 * read-when: Changing the order in which a review route's request is read, checked and answered.
 */

import { errorBody, statusFor } from "../../contract/error-body.ts";
import { HEADER } from "../../contract/headers.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { HEALTH_FIELD } from "../../contract/routes.ts";
import type { ReviewRouteName } from "../../contract/routes.ts";
import { sendJson, sendScript } from "./answers.ts";
import { BODY_MAX_BYTES } from "./bodies.ts";
import { handlerFor } from "./routes.ts";
import type { Outcome } from "./route-types.ts";
import { refusalBody, logFault, parsedBody, queryOf, tooLargeBody } from "./server-request.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

function withPageExtras(
  parts: RequestParts,
  request: ServerRequest,
  review: string | null,
  outcome: Outcome
): Outcome {
  if (!("body" in outcome) || !isJsonObject(outcome.body)) return outcome;
  const body: Record<string, unknown> = { ...outcome.body, always_on: parts.alwaysOn };
  const origin = request.origin;
  if (origin === undefined) body["state_id"] = parts.stateId;
  else if (review !== null && review !== "") {
    const about = parts.addresses.about(review, origin, parts.auth.addressKnown(review, origin));
    if (about.known !== null) body[HEALTH_FIELD.ADDRESS_KNOWN] = about.known;
    if (about.retired) body[HEALTH_FIELD.REVIEW_RETIRED] = true;
  }
  return { status: outcome.status, body };
}

export async function answerReviewRoute(parts: RequestParts, request: ServerRequest, routeName: ReviewRouteName): Promise<void> {
  const { req, res, url, requestId } = request;
  let bytes: Buffer = Buffer.alloc(0);
  if (req.method === "POST") {
    const read = await parts.bodies.of(req, BODY_MAX_BYTES);
    if (read.state === "too-large") {
      sendJson(res, {
        status: statusFor("PROTO_TOO_LARGE"),
        body: tooLargeBody(parts, routeName, requestId),
        origin: parts.addresses.readableBy(request.rawPath, request.origin),
        requestId
      });
      return;
    }
    if (read.state === "broken") {
      parts.auth.refuse({ routeName, requestId }, "PROTO_BAD_REQUEST", read.why);
      sendJson(res, { status: 400, body: errorBody("PROTO_BAD_REQUEST", read.why, requestId, null), origin: null, requestId });
      return;
    }
    bytes = read.bytes;
  }
  const body = parsedBody(bytes);
  const inBody = isJsonObject(body) && typeof body["review"] === "string" ? body["review"] : null;
  let review = url.searchParams.get("review");
  if ((review === null || review === "") && inBody !== null) review = inBody;

  const checked = parts.auth.check({ routeName, headers: req.headers, review, method: req.method, path: url.pathname, requestId });
  if (!checked.ok) {
    sendJson(res, { status: checked.status, body: refusalBody(checked.code, requestId, { check: checked.check }), origin: null, requestId });
    return;
  }
  if (checked.review !== null) parts.deps.reviews.touch(checked.review, req.headers[HEADER.CLIENT]);

  let outcome: Outcome;
  try {
    outcome = await handlerFor(routeName)(
      { routeName, review: checked.review, origin: checked.origin, query: queryOf(url), body, requestId },
      parts.deps
    );
  } catch (error) {
    logFault(parts, routeName, requestId, error);
    sendJson(res, { status: 500, body: errorBody("PROTO_SERVER_ERROR", null, requestId, null), origin: checked.origin, requestId });
    return;
  }
  if (routeName === "health") outcome = withPageExtras(parts, request, review, outcome);

  if ("raw" in outcome) {
    sendScript(res, outcome.status, outcome.raw, requestId);
    return;
  }
  if ("error" in outcome) {
    sendJson(res, { status: outcome.status, body: refusalBody(outcome.error.code, requestId, { detail: outcome.error.detail }), origin: checked.origin, requestId });
    return;
  }
  sendJson(res, { status: outcome.status, body: "body" in outcome ? outcome.body : null, origin: checked.origin, requestId });
}
