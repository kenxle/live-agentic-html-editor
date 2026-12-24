/*
 * read-when: Calling a route handler of src/server/http/ from a test, without a running server.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { EVENT, newEvent } from "../../../../../src/contract/events.ts";
import type { EventType, WireEvent } from "../../../../../src/contract/events.ts";
import { isJsonObject } from "../../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../../src/contract/json-object.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import type { RouteName } from "../../../../../src/contract/routes.ts";
import { isSafeId } from "../../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../../src/contract/safe-id.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import { createCatalogState } from "../../../../../src/server/http/catalog-check.ts";
import { handlerFor } from "../../../../../src/server/http/routes.ts";
import type { LibraryActions, Outcome, RouteDeps } from "../../../../../src/server/http/route-types.ts";
import { createQueue } from "../../../../../src/server/library/requests.ts";
import { createStore } from "../../../../../src/server/sessions/agent-sessions.ts";
import { createWatchers } from "../../../../../src/server/sessions/watchers.ts";
import { createSites } from "../../../../../src/server/sites/sites.ts";
import { createEventLog } from "../../../../../src/server/store/event-log.ts";
import { attach } from "../../../../../src/server/store/projection.ts";
import { createReviews } from "../../../../../src/server/store/reviews.ts";

export const NOW: number = Date.parse("2026-12-20T12:00:00.000Z");

export interface Given {
  readonly review?: string | null;
  readonly origin?: string | null;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly assetName?: string | null;
}

export interface Reply {
  readonly status: number;
  readonly body: JsonObject;
  readonly code: string | null;
  readonly detail: string | null;
}

export interface Rig {
  readonly root: string;
  readonly dir: string;
  readonly lines: string[];
  readonly deps: RouteDeps;
  readonly clock: { at: number };
  call(name: RouteName, given?: Given): Reply;
  later(name: RouteName, given?: Given): Promise<Reply>;
  make(id: string, session?: string, target?: string): SafeId;
  ready(review: string, item: Item, type?: EventType, eventId?: string): WireEvent;
  wake(session: string): JsonObject[];
}

export function safeId(text: string): SafeId {
  assert.ok(isSafeId(text));
  return text;
}

export function itemOf(note: string, fields: { readonly id?: string; readonly rev?: number; readonly state?: Item["state"] } = {}): Item {
  return {
    ...newItem({
      kind: KIND.COMMENT,
      state: fields.state ?? STATE.READY,
      note,
      page_origin: "http://127.0.0.1:4321",
      page_path: "/p.html",
      page_title: "Page",
      page_seq: 1,
      ...(fields.id !== undefined && { id: fields.id })
    }),
    ...(fields.rev !== undefined && { rev: fields.rev })
  };
}

export function objectOf(value: unknown): JsonObject {
  assert.ok(isJsonObject(value));
  return value;
}

export function listOf(value: unknown): readonly unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}

function replyOf(outcome: Outcome): Reply {
  if ("error" in outcome) {
    return { status: outcome.status, body: {}, code: outcome.error.code, detail: outcome.error.detail };
  }
  const body = "body" in outcome && isJsonObject(outcome.body) ? outcome.body : {};
  return { status: outcome.status, body, code: null, detail: null };
}

export function rig(t: TestContext, options: { readonly actions?: Partial<LibraryActions> } = {}): Rig {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-routes-")));
  const dir = path.join(root, "state");
  const clock = { at: NOW };
  const lines: string[] = [];
  t.mock.method(console, "error", () => undefined);
  const log = createEventLog({ dir, onServerLog: (line) => lines.push(line) });
  const reviews = createReviews({ dir, log, now: () => clock.at });
  const agentSessions = createStore({
    dir,
    watchers: createWatchers({ probe: () => Promise.resolve({ listening: false, supported: true }) })
  });
  let count = 0;
  const unused = (): never => {
    throw new Error("this test gave no Library action");
  };
  const deps: RouteDeps = {
    dir,
    log,
    reviews,
    agentSessions,
    library: { source: "" },
    catalog: createCatalogState(),
    catalogActions: { list: unused, open: unused, star: unused, rename: unused, request: unused, ...options.actions },
    catalogQueue: createQueue({ dir }),
    summary: { read: () => ({ reviews: [] }) },
    sites: createSites({ dir, home: root }),
    printedPort: () => 1483,
    now: () => clock.at,
    version: "0.0.0-test",
    startedAt: new Date(NOW).toISOString()
  };
  deps.sites.load();
  t.after(() => {
    attach(deps).stop();
    reviews.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function run(name: RouteName, given: Given): Outcome | Promise<Outcome> {
    const review = given.review === undefined || given.review === null ? null : safeId(given.review);
    return handlerFor(name)(
      {
        routeName: name,
        review,
        origin: given.origin ?? null,
        query: given.query ?? {},
        body: given.body ?? null,
        requestId: "q1",
        assetName: given.assetName
      },
      deps
    );
  }

  return {
    root,
    dir,
    lines,
    deps,
    clock,
    call(name, given = {}) {
      const outcome = run(name, given);
      assert.ok(!(outcome instanceof Promise), name + " answered later");
      return replyOf(outcome);
    },
    later: async (name, given = {}) => replyOf(await run(name, given)),
    make(id, session, target) {
      if (session !== undefined && session !== "legacy" && agentSessions.read(session) === null) {
        agentSessions.create({ id: session });
      }
      return reviews.create({ id, agent_session_id: session, target_path: target ?? null, origins: ["null"] }).id;
    },
    ready(review, item, type = EVENT.ITEM_READY, eventId) {
      count += 1;
      return newEvent({
        event: type,
        event_id: eventId ?? "ev_rig_" + String(count),
        review: safeId(review),
        item: item.id,
        rev: item.rev,
        page_path: item.page_path,
        page_title: item.page_title,
        page_seq: item.page_seq,
        payload: { draft: item.state === STATE.DRAFT, record: item }
      });
    },
    wake: (session) => agentSessions.wake.read(session)
  };
}
