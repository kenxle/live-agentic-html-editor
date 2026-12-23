/*
 * read-when: Changing which kind of route a request goes to, what a wrong Host gets, or what is answered while the server is starting.
 */

import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { errorBody, statusFor } from "../../contract/error-body.ts";
import { HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { CHECK } from "../../contract/request-checks.ts";
import { route } from "../../contract/routes.ts";
import { API_VERSION, SERVICE_CONTRACT } from "../../contract/service-contract.ts";
import { classifyHost, HOST_FAMILY } from "../../contract/site-addresses.ts";
import type { HostClass } from "../../contract/site-addresses.ts";
import { createNoteOnce } from "../store/helper-log.ts";
import type { HelperLog } from "../store/helper-log.ts";
import type { ListenerKind } from "../system/listeners.ts";
import { sendJson, sendLibraryJson } from "./answers.ts";
import { BODY_MAX_BYTES, createBodies, SUMMARY_BODY_MAX_BYTES } from "./bodies.ts";
import { answerCommandRoute } from "./command-requests.ts";
import { answerLibraryRoute } from "./library-requests.ts";
import { answerPreflight } from "./preflight.ts";
import { checkProofRequest } from "./proof.ts";
import { createDoor } from "./request-door.ts";
import type { Door } from "./request-door.ts";
import { answerReviewRoute } from "./review-requests.ts";
import { isCatalogPath, matchCatalogRoute, matchRoute, matchSiteRoute, matchSummaryRoute } from "./route-match.ts";
import { newRequestId, newServerRequest, whyOf } from "./server-request.ts";
import type { RequestParts } from "./server-request.ts";
import { answerSignedRoute } from "./signed-requests.ts";

const HOSTS_SHOWN_MAX = 200;
const HOSTS_FULL = "further refused Hosts are not logged until the helper restarts";
const TEXT_PLAIN = "text/plain; charset=utf-8";

export interface StartingHealth {
  readonly version: string;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export interface DispatchParts extends Omit<RequestParts, "bodies"> {
  readonly pages: { handle(req: IncomingMessage, res: ServerResponse, siteName: string): void };
}

export interface Dispatch {
  readonly door: Door;
  answer(kind: ListenerKind): RequestListener;
  ready(parts: DispatchParts): void;
  bodiesBegun(): number;
}

export function createDispatch(options: {
  readonly log: HelperLog;
  readonly starting: StartingHealth;
  readonly pagesPort: () => number | null;
  readonly laheNames: () => boolean;
  readonly beforeEach: () => void;
}): Dispatch {
  const { log, starting, pagesPort, laheNames, beforeEach } = options;
  const bodies = createBodies();
  const refusedHosts = createNoteOnce(log, HOSTS_FULL);
  let parts: (RequestParts & DispatchParts) | null = null;

  function familyOf(req: IncomingMessage, named: boolean): HostClass {
    const port = pagesPort();
    return classifyHost(req.headers[HEADER.HOST], { ...(port !== null && { pagesPort: port }), laheNames: named });
  }

  function isForTheApi(family: HostClass, req: IncomingMessage): boolean {
    return family.family === HOST_FAMILY.API || (family.family === HOST_FAMILY.LIBRARY && isCatalogPath(req.url));
  }

  function startReading(req: IncomingMessage): void {
    if (req.method !== "POST" || !isForTheApi(familyOf(req, laheNames()), req)) return;
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "", "http://" + DEFAULT_HOST).pathname;
    } catch {
      return;
    }
    const signed = matchSummaryRoute(req.method, pathname);
    if (signed !== null) {
      if (checkProofRequest({ routeName: signed.name, headers: req.headers, headersOnly: true }).ok) {
        bodies.begin(req, SUMMARY_BODY_MAX_BYTES);
      }
      return;
    }
    const wanted =
      matchSiteRoute(req.method, pathname) !== null ||
      matchCatalogRoute(req.method, req.url) !== null ||
      matchRoute(req.method, pathname) !== null;
    if (wanted) bodies.begin(req, BODY_MAX_BYTES);
  }

  function whileStarting(req: IncomingMessage, res: ServerResponse): boolean {
    const health = route("health");
    const plain = req.method === health.method && req.url === health.path && req.headers[HEADER.ORIGIN] === undefined;
    if (!plain || familyOf(req, false).family !== HOST_FAMILY.API) return false;
    sendJson(res, {
      status: 200,
      body: {
        ok: true,
        starting: true,
        version: starting.version,
        api: API_VERSION,
        service_contract: SERVICE_CONTRACT,
        started_at: starting.startedAt,
        catalog_seen_at: null,
        always_on: starting.alwaysOn,
        state_id: starting.stateId
      },
      origin: null,
      requestId: null
    });
    return true;
  }

  const door = createDoor({ whileStarting, arriving: startReading });

  async function handle(ready: RequestParts, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const request = newServerRequest(req, res);
    if (request === null) {
      const requestId = newRequestId();
      sendJson(res, {
        status: statusFor("PROTO_BAD_REQUEST"),
        body: errorBody("PROTO_BAD_REQUEST", "not an address", requestId, null),
        origin: null,
        requestId
      });
      return;
    }
    const { url, rawPath, requestId } = request;
    if (req.method === "OPTIONS") {
      answerPreflight(ready, request);
      return;
    }
    const signed = matchSummaryRoute(req.method, url.pathname);
    if (signed !== null) return answerSignedRoute(ready, request, signed.name);
    const command = matchSiteRoute(req.method, url.pathname);
    if (command !== null) return answerCommandRoute(ready, request, command.name);
    const library = matchCatalogRoute(req.method, rawPath);
    if (library !== null) return answerLibraryRoute(ready, request, library);
    const found = matchRoute(req.method, url.pathname);
    if (found !== null) return answerReviewRoute(ready, request, found.name);
    sendJson(res, {
      status: 404,
      body: errorBody("PROTO_BAD_REQUEST", "no route for " + String(req.method) + " " + url.pathname, requestId, null),
      origin: null,
      requestId
    });
  }

  function handleFault(ready: RequestParts, req: IncomingMessage, res: ServerResponse, error: unknown): void {
    log.helperLog("unhandled error serving " + String(req.method) + " " + String(req.url) + ": " + whyOf(error));
    if (res.headersSent) {
      res.end();
      return;
    }
    sendJson(res, {
      status: 500,
      body: errorBody("PROTO_SERVER_ERROR", null, null, null),
      origin: ready.addresses.readableBy(req.url, req.headers[HEADER.ORIGIN]),
      requestId: null
    });
  }

  function servePage(ready: DispatchParts, req: IncomingMessage, res: ServerResponse, name: string): void {
    try {
      ready.pages.handle(req, res, name);
    } catch (error) {
      log.helperLog("unhandled error serving a page of " + name + ": " + whyOf(error));
      if (!res.headersSent) res.writeHead(500, { "content-type": TEXT_PLAIN, "cache-control": "no-store" });
      res.end("could not serve this page\n");
    }
  }

  function refuseHost(req: IncomingMessage, res: ServerResponse, listener: ListenerKind): void {
    const requestId = newRequestId();
    const shown = JSON.stringify((req.headers[HEADER.HOST] ?? "none").slice(0, HOSTS_SHOWN_MAX));
    refusedHosts.say(
      listener + "\u0000" + shown,
      "refused Host " + shown + " on the " + listener + " port: check " + CHECK.HOST + " failed [request " + requestId + "]"
    );
    const status = statusFor("PROTO_BAD_HOST");
    const body = errorBody("PROTO_BAD_HOST", null, requestId, CHECK.HOST);
    if (isCatalogPath(req.url)) {
      sendLibraryJson(res, status, body, requestId);
      return;
    }
    sendJson(res, { status, body, origin: null, requestId });
  }

  function answerNow(listener: ListenerKind, req: IncomingMessage, res: ServerResponse): void {
    const ready = parts;
    if (ready === null) throw new Error("the door was opened before the server was ready");
    const family = familyOf(req, laheNames());
    if (isForTheApi(family, req)) {
      handle(ready, req, res).catch((error: unknown) => {
        handleFault(ready, req, res, error);
      });
      return;
    }
    if (family.family === HOST_FAMILY.PAGE && listener === "pages") {
      servePage(ready, req, res, family.name);
      return;
    }
    refuseHost(req, res, listener);
  }

  return {
    door,
    answer: (kind) => (req, res) => {
      door.admit(req, res, () => {
        beforeEach();
        answerNow(kind, req, res);
      });
    },
    ready(given) {
      parts = { ...given, bodies };
    },
    bodiesBegun: () => bodies.begun()
  };
}
