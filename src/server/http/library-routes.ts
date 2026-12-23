/*
 * read-when: Changing a route of the Library or the menu bar.
 */

import { statusFor } from "../../contract/error-body.ts";
import { SUMMARY_VERSION } from "../../contract/headers.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { readAsset, renderPage } from "../library/page.ts";
import { parseSummaryOpen } from "./request-bodies.ts";
import { badRequest } from "./route-types.ts";
import type { Failed, Handler } from "./route-types.ts";

function versionRefused(): Failed {
  return {
    status: statusFor("SUMMARY_VERSION"),
    error: { code: "SUMMARY_VERSION", detail: "this helper answers summary_version " + String(SUMMARY_VERSION) }
  };
}

export const catalogPage: Handler = (...[, deps]) => ({
  status: 200,
  catalogRaw: { contentType: "text/html; charset=utf-8", bytes: Buffer.from(renderPage(deps.catalog.token), "utf8") }
});

export const catalogAsset: Handler = (request) => {
  const asset = readAsset(request.assetName);
  if (asset === null) return { status: 404, error: { code: "PROTO_BAD_REQUEST", detail: "no such Library asset" } };
  return { status: 200, catalogRaw: { contentType: asset.contentType, bytes: asset.bytes } };
};

export const catalogList: Handler = async (request, deps) => {
  const nowMs = deps.now();
  const outcome = await deps.catalogActions.list(nowMs, request.query["since"] ?? null);
  deps.catalog.markSeen(nowMs);
  return outcome;
};

export const catalogOpen: Handler = (request, deps) => deps.catalogActions.open(request.body || {}, deps.now());
export const catalogStar: Handler = (request, deps) => deps.catalogActions.star(request.body || {}, deps.now());
export const catalogRename: Handler = (request, deps) => deps.catalogActions.rename(request.body || {}, deps.now());
export const catalogRequest: Handler = (request, deps) => deps.catalogActions.request(request.body || {}, deps.now());

export const summaryRead: Handler = (request, deps) =>
  request.query["v"] === String(SUMMARY_VERSION) ? { status: 200, body: deps.summary.read() } : versionRefused();

export const summaryOpen: Handler = async (request, deps) => {
  const version = isJsonObject(request.body) ? request.body["summary_version"] : undefined;
  if (version !== SUMMARY_VERSION) return versionRefused();
  const parsed = parseSummaryOpen(request.body);
  if (!parsed.ok) return badRequest(parsed.detail);
  const opened = await deps.catalogActions.open({ review: parsed.value.review, handoff: false }, deps.now());
  if ("error" in opened) {
    return opened.error.code === "PROTO_NOT_OPENABLE" ? { status: 200, body: { url: null } } : opened;
  }
  const body = "body" in opened && isJsonObject(opened.body) ? opened.body : {};
  return { status: 200, body: { url: body["url"] || null } };
};
