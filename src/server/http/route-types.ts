/*
 * read-when: Changing what a route handler is given or may answer.
 */

import type { FailureCode } from "../../contract/failure-codes.ts";
import type { RouteName } from "../../contract/routes.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import type { RequestQueue } from "../library/requests.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import type { Sites } from "../sites/sites.ts";
import type { EventLog } from "../store/event-log.ts";
import type { Reviews } from "../store/reviews.ts";
import type { CatalogState } from "./catalog-check.ts";

export interface RouteRequest {
  readonly routeName: RouteName;
  readonly review: SafeId | null;
  readonly origin: string | null;
  readonly query: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly requestId: string;
  readonly assetName?: string | null | undefined;
}

export interface ReviewRequest extends RouteRequest {
  readonly review: SafeId;
}

export interface Answered {
  readonly status: number;
  readonly body: unknown;
}

export interface Raw {
  readonly status: number;
  readonly raw: { readonly contentType: string; readonly text: string };
}

export interface LibraryRaw {
  readonly status: number;
  readonly catalogRaw: { readonly contentType: string; readonly bytes: Buffer };
}

export interface Failed {
  readonly status: number;
  readonly error: { readonly code: FailureCode | "SUMMARY_VERSION"; readonly detail: string | null };
}

export type Outcome = Answered | Raw | LibraryRaw | Failed;

export interface LibraryActions {
  list(nowMs: number, since: string | null): Promise<Outcome>;
  open(body: unknown, nowMs: number): Promise<Outcome>;
  star(body: unknown, nowMs: number): Outcome;
  rename(body: unknown, nowMs: number): Outcome;
  request(body: unknown, nowMs: number): Outcome | Promise<Outcome>;
}

export interface RouteDeps {
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly agentSessions: SessionStore;
  readonly library: { readonly source: string };
  readonly catalog: CatalogState;
  readonly catalogActions: LibraryActions;
  readonly catalogQueue: Pick<RequestQueue, "pendingFor">;
  readonly summary: { read(): unknown };
  readonly sites: Sites;
  readonly printedPort: () => number | null;
  readonly now: () => number;
  readonly version: string;
  readonly startedAt: string;
}

export type Handler = (request: RouteRequest, deps: RouteDeps) => Outcome | Promise<Outcome>;
export type ReviewHandler = (request: ReviewRequest, deps: RouteDeps) => Outcome | Promise<Outcome>;

export function badRequest(detail: string): Failed {
  return { status: 400, error: { code: "PROTO_BAD_REQUEST", detail } };
}
