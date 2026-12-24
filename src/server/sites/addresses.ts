/*
 * read-when: Changing how the server decides which address options work, or when a printed address is wrong or does not load.
 */

import dns from "node:dns";
import type { EventEmitter } from "node:events";
import { isJsonObject } from "../../contract/json-object.ts";
import { codeOf, createAddressChecks } from "./address-checks.ts";
import { CHECK_LIMIT_MS, envSeams } from "./address-seams.ts";
import type { Lookup } from "./address-seams.ts";
import { createNameServer } from "./name-server.ts";
import type { NameServer } from "./name-server.ts";

const CHECK_EVERY_MS = 5 * 60 * 1000;
const FIRST_RETRY_MS = 30 * 1000;
const SILENCES_TO_OFF = 3;
const NOT_SET_UP = "not set up";
const NOT_CHECKED = "not checked yet";

export interface OptionReport {
  readonly on: boolean;
  readonly verified: boolean;
  readonly reason: string | null;
}

export interface AddressReport {
  readonly port_free: OptionReport;
  readonly lahe_names: OptionReport;
}

export interface AddressOptions {
  readonly installed: unknown;
  readonly pagesPort: number;
  readonly pagesServers: readonly EventEmitter[];
  readonly stateDir?: string | undefined;
  readonly forwardPort?: number | undefined;
  readonly lookup?: Lookup | undefined;
  readonly intervalMs?: number | undefined;
  readonly limitMs?: number | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly onChange?: ((report: AddressReport) => void) | undefined;
}

export interface Addresses {
  start(): Promise<void>;
  listen(): Promise<void>;
  schedule(): void;
  verifyNow(): Promise<AddressReport>;
  report(): AddressReport;
  close(): Promise<void>;
  nameServerPort(): number | null;
  laheNamesVerified(): boolean;
  printedPort(): number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createAddresses(options: AddressOptions): Addresses {
  const installed = isJsonObject(options.installed) ? options.installed : {};
  const forwardOn = installed["port_80"] === true;
  const resolver = typeof installed["resolver"] === "string" ? installed["resolver"] : "";
  const namesOn = installed["lahe_names"] === true && resolver !== "";
  const namesPort = installed["name_server_port"];
  const offReason = installed["port_80_reason"];
  const seams = envSeams(process.env, options.stateDir);
  const forwardPort = options.forwardPort ?? seams.forwardPort ?? 80;
  const lookup = options.lookup ?? seams.lookup ?? ((name: string) => dns.promises.lookup(name, { family: 4 }));
  const intervalMs = options.intervalMs ?? CHECK_EVERY_MS;
  const limitMs = options.limitMs ?? CHECK_LIMIT_MS;

  let portFree: OptionReport = {
    on: forwardOn,
    verified: false,
    reason: forwardOn ? NOT_CHECKED : typeof offReason === "string" && offReason !== "" ? offReason : NOT_SET_UP
  };
  let laheNames: OptionReport = { on: namesOn, verified: false, reason: namesOn ? NOT_CHECKED : NOT_SET_UP };
  let server: NameServer | null = null;
  let serverError: string | null = null;
  let forwardSilences = 0;
  let nameSilences = 0;
  let unanswered = 0;
  let scheduling = false;
  let timer: NodeJS.Timeout | null = null;
  let closed = false;
  let running: Promise<AddressReport> | null = null;

  function say(line: string): void {
    try {
      options.log?.(line);
    } catch {
      return;
    }
  }

  if (seams.ignored.length > 0) {
    say("ignoring " + seams.ignored.join(" and ") + ": test settings, honored only for a state folder under the temp folder");
  }

  const checks = createAddressChecks({ pagesPort: options.pagesPort, forwardPort, lookup, resolver, limitMs });
  const watched = options.pagesServers;
  for (const listener of watched) listener.prependListener("request", checks.onRequest);

  function report(): AddressReport {
    return { port_free: { ...portFree }, lahe_names: { ...laheNames } };
  }

  function changed(label: string, before: OptionReport, after: OptionReport): boolean {
    if (before.verified === after.verified && before.reason === after.reason) return false;
    say(label + (after.verified ? "verified" : "off, " + String(after.reason)));
    return true;
  }

  function setPortFree(verified: boolean, reason: string | null): boolean {
    const before = portFree;
    portFree = { on: before.on, verified, reason };
    return changed("port-free addresses: ", before, portFree);
  }

  function setLaheNames(verified: boolean, reason: string | null): boolean {
    const before = laheNames;
    laheNames = { on: before.on, verified, reason };
    return changed(".lahe names: ", before, laheNames);
  }

  function isClosed(): boolean {
    return closed;
  }

  async function checkForward(): Promise<boolean> {
    if (!forwardOn) return false;
    const answer = await checks.throughForward();
    if (isClosed()) return false;
    switch (answer.is) {
      case "proved":
        forwardSilences = 0;
        return setPortFree(true, null);
      case "refuted":
        forwardSilences = 0;
        return setPortFree(false, answer.reason);
      case "no-answer":
        forwardSilences += 1;
        unanswered += 1;
        if (portFree.verified && forwardSilences < SILENCES_TO_OFF) return false;
        return setPortFree(
          false,
          "port 80 did not answer the check in time; addresses keep :" + String(options.pagesPort)
        );
    }
  }

  async function checkNames(): Promise<boolean> {
    if (!namesOn || closed) return false;
    if (server === null) return setLaheNames(false, serverError ?? "the name server is not running");
    const answer = await checks.forName();
    if (isClosed()) return false;
    switch (answer.is) {
      case "proved":
        nameSilences = 0;
        return setLaheNames(true, null);
      case "refuted":
        nameSilences = 0;
        return setLaheNames(false, answer.reason);
      case "no-answer":
        nameSilences += 1;
        unanswered += 1;
        if (laheNames.verified && nameSilences < SILENCES_TO_OFF) return false;
        return setLaheNames(false, "the .lahe check got no answer in time; it runs again soon");
    }
  }

  async function runChecks(): Promise<AddressReport> {
    if (closed) return report();
    const silentBefore = unanswered;
    const forwardChanged = await checkForward();
    const namesChanged = await checkNames();
    if (unanswered === silentBefore) unanswered = 0;
    else unanswered = silentBefore + 1;
    if ((forwardChanged || namesChanged) && !isClosed()) {
      try {
        options.onChange?.(report());
      } catch (error) {
        say("address change was not recorded: " + messageOf(error));
      }
    }
    return report();
  }

  function disarm(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function arm(): void {
    disarm();
    if (!scheduling || closed || intervalMs <= 0 || !(forwardOn || namesOn)) return;
    const wait = unanswered === 0 ? intervalMs : Math.min(FIRST_RETRY_MS * 2 ** (unanswered - 1), intervalMs);
    timer = setTimeout(() => {
      verifyNow().catch((error: unknown) => {
        say("address check failed: " + messageOf(error));
      });
    }, wait);
    timer.unref();
  }

  function verifyNow(): Promise<AddressReport> {
    running ??= runChecks().finally(() => {
      running = null;
      arm();
    });
    return running;
  }

  async function listen(): Promise<void> {
    if (!namesOn || server !== null) return;
    const candidate = createNameServer({
      ...(typeof namesPort === "number" ? { port: namesPort } : {}),
      onQuery: checks.onQuery,
      log: say
    });
    try {
      await candidate.start();
      server = candidate;
    } catch (error) {
      const code = codeOf(error);
      serverError =
        "the name server could not answer on port " +
        String(namesPort) +
        " (" +
        (typeof code === "string" ? code : messageOf(error)) +
        ")";
      await candidate.close();
    }
  }

  function schedule(): void {
    scheduling = true;
    if (timer === null) arm();
  }

  return {
    async start() {
      await listen();
      await verifyNow();
      schedule();
    },
    listen,
    schedule,
    verifyNow,
    report,
    async close() {
      closed = true;
      disarm();
      checks.abandon();
      for (const listener of watched) listener.removeListener("request", checks.onRequest);
      const open = server;
      server = null;
      await open?.close();
    },
    nameServerPort: () => server?.port() ?? null,
    laheNamesVerified: () => laheNames.verified,
    printedPort: () => (portFree.verified ? 80 : options.pagesPort)
  };
}
