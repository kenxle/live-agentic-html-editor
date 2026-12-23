/*
 * read-when: Changing the order in which the server starts or stops, or when lahe serve fails.
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HOST, DEFAULT_PORT } from "../contract/helper-address.ts";
import { isJsonObject } from "../contract/json-object.ts";
import type { JsonObject } from "../contract/json-object.ts";
import { CATALOG } from "../contract/library.ts";
import type { CatalogState } from "./http/catalog-check.ts";
import { createDispatch } from "./http/dispatch.ts";
import { loadLibrary } from "./http/layer-script.ts";
import { loadEverything } from "./loading.ts";
import { tick as checkIcon } from "./menu-bar/rebuild-tick.ts";
import { readyDetails, startLines } from "./ready-report.ts";
import type { Serving } from "./ready-report.ts";
import { createServerParts } from "./server-parts.ts";
import type { PartSeams, ServerParts } from "./server-parts.ts";
import { createAddresses } from "./sites/addresses.ts";
import type { AddressOptions, Addresses } from "./sites/addresses.ts";
import { ensureCliSecret } from "./sites/cli-secret.ts";
import { provedByLastServer } from "./sites/kept-proof.ts";
import { activate, deactivate } from "./sites/site-registry.ts";
import { createSites } from "./sites/sites.ts";
import type { Sites } from "./sites/sites.ts";
import { stopLeftovers } from "./sites/static-servers.ts";
import { createEventLog } from "./store/event-log.ts";
import type { EventLog } from "./store/event-log.ts";
import { currentItems, startWatching } from "./store/projection.ts";
import { hold, release, tick as lookAgain } from "./store/review-files.ts";
import { createReviews } from "./store/reviews.ts";
import type { Reviews } from "./store/reviews.ts";
import { ensureDir, stateDir } from "./store/state-dir.ts";
import { createBeat } from "./system/beat.ts";
import type { Schedule } from "./system/beat.ts";
import { installedFor } from "./system/install-record.ts";
import { createListeners } from "./system/listeners.ts";
import type { ListenerAddress } from "./system/listeners.ts";
import { otherServerOf } from "./system/one-server.ts";
import { pagesPortFrom } from "./system/pages-port.ts";
import { createSelfStop, REASON } from "./system/self-stop.ts";
import type { StopReason } from "./system/self-stop.ts";
import { createStallClock } from "./system/stall-clock.ts";
import { readToken, stateToken } from "./system/state-id.ts";
import { clearStopMarker, refuseWhileStopped, startedByLoginItem } from "./system/stop-hold.ts";
import type { Launch } from "./system/stop-hold.ts";

export { BODY_MAX_BYTES as MAX_BODY_BYTES } from "./http/bodies.ts";
export { loadLibrary } from "./http/layer-script.ts";
export { HEALTH_PROBE_TIMEOUT_MS, probeHealth } from "./system/health-probe.ts";
export { pagesPortFrom } from "./system/pages-port.ts";

export const VERSION: string = versionOfClone();

export interface ServeOptions extends PartSeams {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly pagesPort?: number | undefined;
  readonly stateDir?: string | undefined;
  readonly allowInsideCheckout?: boolean | undefined;
  readonly alwaysOn?: boolean | undefined;
  readonly reviews?: readonly string[] | undefined;
  readonly origins?: readonly string[] | undefined;
  readonly quiet?: boolean | undefined;
  readonly onSelfStop?: ((reason: StopReason) => void) | undefined;
  readonly reviewSessions?: Readonly<Partial<Record<string, string>>> | null | undefined;
  readonly sitesHome?: string | undefined;
  readonly ipv6Loopback?: string | undefined;
  readonly schedule?: Schedule | undefined;
  readonly launch?: Launch | undefined;
  readonly addresses?: Partial<AddressOptions> | undefined;
  readonly selfStopGraceMs?: number | undefined;
  readonly selfStopSweepMs?: number | undefined;
}

export interface RunningServer {
  readonly port: number;
  readonly pagesPort: number;
  readonly host: string;
  readonly url: string;
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly catalog: CatalogState;
  readonly sites: Sites;
  listeners(): readonly ListenerAddress[];
  addresses(): Addresses;
  sweepLibrarySessions(atMs?: number): Promise<unknown>;
  bodiesBegun(): number;
  checkSelfStop(): StopReason | null;
  close(): Promise<void>;
}

interface Start {
  readonly dir: string;
  readonly host: string;
  readonly port: number;
  readonly alwaysOn: boolean;
  readonly installed: JsonObject | null;
  readonly atLogin: boolean;
}

type Took = (giveBack: () => unknown) => void;

function versionOfClone(): string {
  const file = path.join(import.meta.dirname, "..", "..", "package.json");
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  return isJsonObject(parsed) && typeof parsed["version"] === "string" ? parsed["version"] : "";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function envMs(name: string): number | undefined {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function whoStarts(options: ServeOptions): Start {
  if ((options.origins ?? []).length > 0 && (options.reviews ?? []).length === 0) throw new Error("--origin needs --review");
  const asked = options.stateDir ?? "";
  const dir = stateDir(asked === "" ? {} : { dir: asked, allowInsideCheckout: options.allowInsideCheckout === true });
  const host = options.host === undefined || options.host === "" ? DEFAULT_HOST : options.host;
  const port = options.port ?? DEFAULT_PORT;
  const alwaysOn = options.alwaysOn === true;
  const installed = installedFor(dir, port);
  const atLogin = alwaysOn && startedByLoginItem(installed, options.launch);
  if (!atLogin) refuseWhileStopped(dir);
  return { dir, host, port, alwaysOn, installed, atLogin };
}

async function refuseBesideAnother({ dir, port }: Start): Promise<void> {
  const id = readToken(dir);
  const other = await otherServerOf(dir, id.state === "token" ? id.token : null, port);
  if (other === null) return;
  throw new Error(
    "the helper for this state folder is already running on port " +
      String(other.port) +
      ", so a second one was not started: two would write the same files"
  );
}

function openNamedReviews(options: ServeOptions, reviews: Reviews, parts: ServerParts): void {
  for (const id of options.reviews ?? []) {
    const session = options.reviewSessions?.[id] ?? "";
    if (session !== "" && parts.agentSessions.read(session) === null) parts.agentSessions.create({ id: session });
    reviews.create({ id, origins: options.origins ?? [], agent_session_id: session === "" ? undefined : session });
  }
}

async function started(options: ServeOptions, took: Took): Promise<RunningServer> {
  const start = whoStarts(options);
  const { dir, alwaysOn, installed } = start;
  const script = loadLibrary();
  await refuseBesideAnother(start);
  ensureDir(dir);
  const stateId = stateToken(dir);
  const startedAt = new Date().toISOString();

  let parts: ServerParts | null = null;
  let addresses: Addresses | null = null;
  let boundPagesPort: number | null = null;
  const log = createEventLog({ dir, onAppend: (id) => parts?.touched(id) });
  const say = (line: string): void => {
    log.helperLog(line);
  };
  const reviews = createReviews({ dir, log });
  const sites = createSites({ dir, home: options.sitesHome, log: say });
  const stallClock = createStallClock({
    onStall: (lateMs) => {
      reviews.stalled(lateMs);
    }
  });
  const laheNames = (): boolean => addresses?.laheNamesVerified() ?? false;
  const dispatch = createDispatch({
    log,
    starting: { version: VERSION, startedAt, alwaysOn, stateId },
    pagesPort: () => boundPagesPort,
    laheNames,
    beforeEach: () => {
      stallClock.look();
    }
  });

  const listeners = createListeners({
    host: start.host,
    port: start.port,
    pagesPort: pagesPortFrom(options),
    ipv6Loopback: options.ipv6Loopback,
    answer: (kind) => dispatch.answer(kind),
    log
  });
  const bound = await listeners.bind();
  boundPagesPort = bound.pagesPort;
  took(() => listeners.close());

  hold(dir);
  took(() => {
    release(dir);
  });
  const oldServers = await loadEverything({ dir, reviews, sites });
  ensureCliSecret(dir);

  const checked = createAddresses({
    installed,
    stateDir: dir,
    pagesPort: bound.pagesPort,
    pagesServers: listeners.servers("pages"),
    log: say,
    proved: provedByLastServer(dir, installed),
    onChange: () => {
      reviews.writeReadyFile(readyDetails(serving));
    },
    ...options.addresses
  });
  addresses = checked;
  took(() => checked.close());
  const serving: Serving = { bound, addresses: checked, startedAt, alwaysOn, installed };

  const made = createServerParts(
    { dir, log, reviews, sites, script, bound, addresses: checked, version: VERSION, startedAt, alwaysOn, stateId },
    options
  );
  parts = made;
  took(() => {
    made.stop();
  });
  openNamedReviews(options, reviews, made);
  dispatch.ready(made.requests);
  startWatching(made.deps);
  activate(dir, {
    sites,
    pagesPort: bound.pagesPort,
    printedPort: () => checked.printedPort(),
    laheNames,
    oldServers: oldServers.held,
    items: (reviewId) => currentItems(made.deps, reviewId)
  });
  took(() => {
    deactivate(dir);
  });

  await checked.listen();
  checked.schedule();
  checked.verifyNow().catch((error: unknown) => {
    say("address check failed: " + messageOf(error));
  });
  reviews.writeReadyFile(readyDetails(serving));
  if (start.atLogin) clearStopMarker(dir);
  reviews.loadSessions();

  const beat = createBeat({
    log,
    everyMs: CATALOG.POLL_MS,
    schedule: options.schedule,
    steps: [
      { failed: "Library sweep failed", run: () => made.sweepLibrarySessions() },
      { failed: "the look at the reviews again failed", run: () => lookAgain(dir) },
      {
        failed: "the look at service.json failed",
        run: () => {
          reviews.mendReadyFile(stateId);
        }
      },
      { failed: "menu bar rebuild check failed", run: () => (alwaysOn ? checkIcon({ stateDir: dir }) : null) }
    ]
  });
  took(() => {
    beat.stop();
  });
  beat.start();
  took(() => {
    stallClock.stop();
  });
  stallClock.start();
  dispatch.door.open();

  const url = "http://" + start.host + ":" + String(bound.port);
  startLines(serving, { dir, url, reviews: reviews.list() }).forEach(say);
  if (options.quiet !== true) process.stdout.write("lahe serve listening on " + url + "\n");

  stopLeftovers(dir, { records: oldServers.records }).then(
    (stopped) => {
      if (stopped > 0) {
        say("stopped " + String(stopped) + " page server" + (stopped === 1 ? "" : "s") + " left over from before stable addresses");
      }
    },
    (error: unknown) => {
      say("could not check for leftover page servers: " + messageOf(error));
    }
  );
  made.warm().catch((error: unknown) => {
    say("summary: could not look at the reviews ahead of the menu bar: " + messageOf(error));
  });

  async function stop(): Promise<void> {
    beat.stop();
    selfStop.stop();
    stallClock.stop();
    made.stop();
    const portsClosed = Promise.all([listeners.close(), checked.close()]);
    await dispatch.door.empty();
    await nextTurn();
    reviews.stop();
    deactivate(dir);
    release(dir);
    await portsClosed;
  }

  let stopping: Promise<void> | null = null;
  function close(): Promise<void> {
    stopping ??= stop();
    return stopping;
  }

  const selfStop = createSelfStop({
    dir,
    agentSessions: made.agentSessions,
    reviews,
    catalog: made.catalog,
    now: options.now,
    log,
    owner: { pid: process.pid, started_at: startedAt },
    alwaysOn,
    graceMs: options.selfStopGraceMs ?? envMs("LAHE_SELF_STOP_GRACE_MS"),
    sweepMs: options.selfStopSweepMs ?? envMs("LAHE_SELF_STOP_SWEEP_MS"),
    onStop: (reason) => {
      if (reason === REASON.STATE_DIR_GONE) {
        process.stderr.write("lahe serve: the state directory " + dir + " is gone; stopping\n");
      }
      void close().then(() => options.onSelfStop?.(reason));
    }
  });
  selfStop.start();

  return {
    port: bound.port,
    pagesPort: bound.pagesPort,
    host: start.host,
    url,
    dir,
    log,
    reviews,
    catalog: made.catalog,
    sites,
    listeners: () => listeners.addresses(),
    addresses: () => checked,
    sweepLibrarySessions: (atMs) => made.sweepLibrarySessions(atMs),
    bodiesBegun: () => dispatch.bodiesBegun(),
    checkSelfStop: () => selfStop.check(),
    close
  };
}

export async function serve(options: ServeOptions = {}): Promise<RunningServer> {
  const taken: (() => unknown)[] = [];
  try {
    return await started(options, (giveBack) => {
      taken.unshift(giveBack);
    });
  } catch (error) {
    for (const giveBack of taken) {
      try {
        await giveBack();
      } catch {
        continue;
      }
    }
    throw error;
  }
}
