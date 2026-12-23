/*
 * read-when: Changing how a Library request is read, checked and answered, or when the Library counts as seen.
 */

import type { ServerResponse } from "node:http";
import { errorBody, statusFor } from "../../contract/error-body.ts";
import { sendLibraryBytes, sendLibraryJson } from "./answers.ts";
import { BODY_MAX_BYTES } from "./bodies.ts";
import type { LibraryMatch } from "./route-match.ts";
import { handlerFor } from "./routes.ts";
import type { Outcome, RouteDeps } from "./route-types.ts";
import { refusalBody, logFault, parsedBody, queryOf, tooLargeBody } from "./server-request.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

function seenWhenSent(res: ServerResponse, deps: RouteDeps): void {
  res.once("finish", () => {
    deps.catalog.markSeen(deps.now());
  });
}

export async function answerLibraryRoute(parts: RequestParts, request: ServerRequest, match: LibraryMatch): Promise<void> {
  const { req, res, url, requestId } = request;
  const routeName = match.route.name;
  let body: unknown = null;
  if (req.method === "POST") {
    const read = await parts.bodies.of(req, BODY_MAX_BYTES);
    if (read.state === "too-large") {
      sendLibraryJson(res, statusFor("PROTO_TOO_LARGE"), tooLargeBody(parts, routeName, requestId), requestId);
      return;
    }
    if (read.state === "broken") {
      parts.auth.refuse({ routeName, requestId }, "PROTO_BAD_REQUEST", read.why);
      sendLibraryJson(res, 400, errorBody("PROTO_BAD_REQUEST", read.why, requestId, null), requestId);
      return;
    }
    body = parsedBody(read.bytes);
  }

  const checked = parts.auth.check({ routeName, headers: req.headers, review: null, method: req.method, path: url.pathname, requestId });
  if (!checked.ok) {
    sendLibraryJson(res, checked.status, refusalBody(checked.code, requestId, { check: checked.check }), requestId);
    return;
  }

  let outcome: Outcome;
  try {
    outcome = await handlerFor(routeName)(
      { routeName, review: null, origin: null, query: queryOf(url), assetName: match.assetName, body, requestId },
      parts.deps
    );
  } catch (error) {
    logFault(parts, routeName, requestId, error);
    sendLibraryJson(res, 500, errorBody("PROTO_SERVER_ERROR", null, requestId, null), requestId);
    return;
  }

  if (routeName === "catalog.list") seenWhenSent(res, parts.deps);
  if ("catalogRaw" in outcome) {
    sendLibraryBytes(res, outcome.status, outcome.catalogRaw.contentType, outcome.catalogRaw.bytes, requestId);
    return;
  }
  const answer = "error" in outcome ? refusalBody(outcome.error.code, requestId, { detail: outcome.error.detail }) : "body" in outcome ? outcome.body : null;
  sendLibraryJson(res, outcome.status, answer, requestId);
}
