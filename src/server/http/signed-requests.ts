/*
 * read-when: Changing how a signed request, the menu bar's or a command's, is checked and answered.
 */

import { statusFor } from "../../contract/error-body.ts";
import { HEADER, PROOF } from "../../contract/headers.ts";
import { CHECK } from "../../contract/request-checks.ts";
import type { SummaryRouteName } from "../../contract/routes.ts";
import { sendSigned } from "./answers.ts";
import type { AuthRefusal, AuthRequest } from "./auth.ts";
import { SUMMARY_BODY_MAX_BYTES } from "./bodies.ts";
import { handlerFor } from "./routes.ts";
import type { Outcome } from "./route-types.ts";
import { logFault, parsedBody, queryOf } from "./server-request.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export async function answerSignedRoute(parts: RequestParts, request: ServerRequest, routeName: SummaryRouteName): Promise<void> {
  const { req, res, url, rawPath, requestId } = request;
  const given = req.headers[HEADER.PROOF_NONCE];
  const nonce = typeof given === "string" && PROOF.NONCE_PATTERN.test(given) ? given : "";

  function send(status: number, body: unknown): void {
    sendSigned(res, { status, body, nonce, requestId }, parts.cliSecret());
  }
  function refused(checked: AuthRefusal): void {
    const detail = checked.check === CHECK.PROOF ? "the proof did not check" : "check " + String(checked.check) + " failed";
    send(statusFor("AUTH_REFUSED"), { error: { code: "AUTH_REFUSED", detail } });
  }
  function failed(error: unknown): void {
    logFault(parts, routeName, requestId, error);
    send(500, { error: { code: "PROTO_SERVER_ERROR", detail: "the helper could not answer; its log says why" } });
  }

  const asked: AuthRequest = {
    routeName,
    headers: req.headers,
    review: null,
    method: req.method,
    path: url.pathname,
    target: rawPath,
    requestId
  };
  const headersChecked = parts.auth.check({ ...asked, body: Buffer.alloc(0), headersOnly: true });
  if (!headersChecked.ok) {
    refused(headersChecked);
    return;
  }
  let bytes: Buffer = Buffer.alloc(0);
  if (req.method === "POST") {
    const read = await parts.bodies.of(req, SUMMARY_BODY_MAX_BYTES);
    if (read.state === "broken") {
      failed(new Error(read.why));
      return;
    }
    if (read.state === "too-large") {
      parts.auth.refuse({ routeName, requestId }, "BODY_TOO_LARGE", "over " + String(SUMMARY_BODY_MAX_BYTES) + " bytes");
      send(413, { error: { code: "BODY_TOO_LARGE", detail: "the body is over " + String(SUMMARY_BODY_MAX_BYTES) + " bytes" } });
      return;
    }
    bytes = read.bytes;
  }
  const checked = parts.auth.check({ ...asked, body: bytes });
  if (!checked.ok) {
    refused(checked);
    return;
  }

  let outcome: Outcome;
  try {
    outcome = await handlerFor(routeName)(
      { routeName, review: null, origin: null, query: queryOf(url), body: parsedBody(bytes), requestId },
      parts.deps
    );
  } catch (error) {
    failed(error);
    return;
  }
  if ("error" in outcome) {
    send(outcome.status, { error: { code: outcome.error.code, detail: outcome.error.detail } });
    return;
  }
  send(outcome.status, "body" in outcome ? outcome.body : null);
}
