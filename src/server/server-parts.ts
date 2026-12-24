/*
 * read-when: Adding a part to the server, or changing what its reviews, Library, menu bar and routes are given.
 */

import { createAuth } from "./http/auth.ts";
import { createCatalogState } from "./http/catalog-check.ts";
import type { CatalogState } from "./http/catalog-check.ts";
import type { DispatchParts } from "./http/dispatch.ts";
import type { LayerScript } from "./http/layer-script.ts";
import { createPageAddresses } from "./http/page-addresses.ts";
import type { RouteDeps } from "./http/route-types.ts";
import { createCatalogActions } from "./library/actions.ts";
import { createReader } from "./library/reader.ts";
import { createQueue } from "./library/requests.ts";
import { createCatalogSites } from "./library/sites.ts";
import { createCatalogStore } from "./library/store.ts";
import { createSummary } from "./menu-bar/summary.ts";
import { createStore } from "./sessions/agent-sessions.ts";
import type { SessionStore } from "./sessions/agent-sessions.ts";
import type { Addresses } from "./sites/addresses.ts";
import { createHeldSecret } from "./sites/cli-secret.ts";
import { libraryAddress } from "./sites/lahe-pages.ts";
import { createPageRoutes } from "./sites/page-routes.ts";
import type { Sites } from "./sites/sites.ts";
import type { EventLog } from "./store/event-log.ts";
import { foldOnce } from "./store/projection.ts";
import type { Reviews } from "./store/reviews.ts";
import type { Bound } from "./system/listeners.ts";

export interface PartSeams {
  readonly now?: (() => number) | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly uid?: number | null | undefined;
}

export interface Loaded {
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly sites: Sites;
  readonly script: LayerScript;
  readonly bound: Bound;
  readonly addresses: Addresses;
  readonly version: string;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export interface ServerParts {
  readonly requests: DispatchParts;
  readonly catalog: CatalogState;
  readonly agentSessions: SessionStore;
  readonly deps: RouteDeps;
  sweepLibrarySessions(atMs?: number): Promise<unknown>;
  touched(reviewId: string): void;
  warm(): Promise<unknown>;
  stop(): void;
}

export function createServerParts(loaded: Loaded, seams: PartSeams): ServerParts {
  const { dir, log, reviews, sites, bound, addresses, version, startedAt, alwaysOn } = loaded;
  const now = seams.now ?? ((): number => Date.now());
  const printedPort = (): number => addresses.printedPort();
  const say = (line: string, atMs?: number): void => {
    log.serverLog(line, atMs);
  };

  const pages = createPageRoutes({ dir, sites, log, printedPort });
  const pageAddresses = createPageAddresses({ dir, reviews, sites, pagesPort: bound.pagesPort, addresses });
  const catalog = createCatalogState();
  catalog.port = bound.port;
  catalog.pagesPort = bound.pagesPort;
  const cliSecret = createHeldSecret(dir);
  const auth = createAuth({ log, reviews, catalog, cliSecret, siteOriginAllowed: (id, origin) => pageAddresses.siteOriginAllowed(id, origin), now });
  const agentSessions = createStore({ dir });

  const queue = createQueue({ dir, writeExpired: true, pidAlive: seams.pidAlive, log: say });
  const librarySites = createCatalogSites({ dir, sites, reviews, port: printedPort, log: say });
  const reader = createReader({ dir, pidAlive: seams.pidAlive, pages: librarySites, queue });
  const actions = createCatalogActions({
    dir,
    reader,
    queue,
    store: createCatalogStore({ dir }),
    sessions: agentSessions,
    pages: librarySites,
    pidAlive: seams.pidAlive,
    uid: seams.uid,
    alwaysOn,
    log: say
  });
  const summary = createSummary({
    log: say,
    foldReplies: (reviewId) => foldOnce(deps, reviewId),
    dir,
    reader,
    reviews,
    now,
    version,
    startedAt,
    alwaysOn,
    libraryUrl: () => libraryAddress(printedPort())
  });
  const deps: RouteDeps = {
    dir,
    log,
    reviews,
    agentSessions,
    library: loaded.script,
    catalog,
    catalogActions: actions,
    catalogQueue: queue,
    summary,
    sites,
    printedPort,
    now,
    version,
    startedAt
  };

  return {
    requests: { auth, addresses: pageAddresses, deps, log, cliSecret, alwaysOn, stateId: loaded.stateId, pages },
    catalog,
    agentSessions,
    deps,
    sweepLibrarySessions: (atMs = now()) => actions.sweepLibrarySessions(atMs),
    touched(reviewId) {
      summary.touched(reviewId);
      reader.touched(reviewId);
    },
    warm: () => summary.warm(),
    stop() {
      summary.stop();
    }
  };
}
