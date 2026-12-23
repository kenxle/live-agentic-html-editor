/*
 * read-when: Calling the dispatch of src/server/http/ from a test, with real stores behind real listeners and no start of a server.
 */

import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import type { TestContext } from "node:test";
import { createAuth } from "../../../../../src/server/http/auth.ts";
import { createDispatch } from "../../../../../src/server/http/dispatch.ts";
import type { Dispatch } from "../../../../../src/server/http/dispatch.ts";
import { createPageAddresses } from "../../../../../src/server/http/page-addresses.ts";
import type { LibraryActions, RouteDeps } from "../../../../../src/server/http/route-types.ts";
import { rig } from "./rig.ts";
import type { Rig } from "./rig.ts";
import { listening, until } from "./wire.ts";

export const SECRET: string = "a".repeat(64);
export const PAGES_PORT = 1483;

export interface Dispatched {
  readonly world: Rig;
  readonly dispatch: Dispatch;
  readonly api: number;
  readonly pages: number;
  readonly served: string[];
  readonly arrived: IncomingMessage[];
  readonly deps: RouteDeps;
  readonly token: string;
  ready(): void;
  settled(count: number): Promise<void>;
}

export interface Wanted {
  readonly actions?: Partial<LibraryActions>;
  readonly lahe?: boolean;
  readonly laheOn?: boolean;
  readonly waiting?: boolean;
  readonly pageFails?: boolean;
  readonly deps?: (deps: RouteDeps) => Partial<RouteDeps>;
}

export async function dispatched(t: TestContext, wanted: Wanted = {}): Promise<Dispatched> {
  const world = rig(t, wanted.actions === undefined ? {} : { actions: wanted.actions });
  world.make("r_one");
  world.make("r_two");
  const deps: RouteDeps = { ...world.deps, ...wanted.deps?.(world.deps) };
  const token = deps.reviews.get("r_one")?.token;
  assert.ok(token !== undefined);
  const lahe = wanted.lahe === true;
  const served: string[] = [];
  const arrived: IncomingMessage[] = [];
  const dispatch = createDispatch({
    log: deps.log,
    starting: { version: "1", startedAt: "2026-01-01T00:00:00.000Z", alwaysOn: false, stateId: "state-1" },
    pagesPort: () => PAGES_PORT,
    laheNames: () => lahe,
    beforeEach: () => undefined
  });
  const addresses = createPageAddresses({
    dir: deps.dir,
    reviews: deps.reviews,
    sites: deps.sites,
    pagesPort: PAGES_PORT,
    addresses: {
      laheNamesVerified: () => lahe,
      report: () => ({
        port_free: { on: false, verified: false, reason: null },
        lahe_names: { on: wanted.laheOn ?? lahe, verified: lahe, reason: null }
      })
    }
  });
  const auth = createAuth({
    log: deps.log,
    reviews: deps.reviews,
    catalog: deps.catalog,
    cliSecret: () => SECRET,
    siteOriginAllowed: (review, origin) => addresses.siteOriginAllowed(review, origin)
  });
  async function listen(kind: "api" | "pages"): Promise<number> {
    const listener = dispatch.answer(kind);
    return listening(t, (req, res) => {
      arrived.push(req);
      listener(req, res);
    });
  }
  const api = await listen("api");
  const pages = await listen("pages");
  deps.catalog.port = api;
  deps.catalog.pagesPort = PAGES_PORT;

  function ready(): void {
    dispatch.ready({
      auth,
      addresses,
      deps,
      log: deps.log,
      cliSecret: () => SECRET,
      alwaysOn: false,
      stateId: "state-1",
      pages: {
        handle: (...[, res, name]) => {
          served.push(name);
          if (wanted.pageFails === true) throw new Error("no such drawing at /secret/path");
          res.end("page");
        }
      }
    });
    dispatch.door.open();
  }
  if (wanted.waiting !== true) ready();
  return {
    world,
    dispatch,
    api,
    pages,
    served,
    arrived,
    deps,
    token,
    ready,
    settled: (count) => until(() => arrived.length >= count)
  };
}
