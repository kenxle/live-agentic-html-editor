/*
 * read-when: Changing how the helper decides which address options work, or when a printed address is wrong or does not load.
 */

import crypto from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns";
import type { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { createNameServer, ENDING } from "./name-server.ts";
import type { NameServer } from "./name-server.ts";

export const FORWARD_PATH = "/.lahe-forward-check/";

const CHECK_EVERY_MS = 5 * 60 * 1000;
const CHECK_LIMIT_MS = 15 * 1000;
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

export type Lookup = (name: string) => Promise<{ readonly address: string }>;

export interface AddressOptions {
  readonly installed: unknown;
  readonly pagesPort: number;
  readonly pagesServers: readonly EventEmitter[];
  readonly stateDir?: string | undefined;
  readonly proved?: boolean | undefined;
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
  laheProvedOn(): number | null;
  laheNamesVerified(): boolean;
  printedPort(): number;
}

export interface EnvSeams {
  readonly forwardPort?: number;
  readonly lookup?: Lookup;
  readonly ignored: readonly string[];
}

type CheckAnswer =
  | { readonly is: "proved" }
  | { readonly is: "refuted"; readonly reason: string }
  | { readonly is: "no-answer" };

interface Awaited {
  readonly value: string;
  readonly arrived: () => void;
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fresh(): string {
  return crypto.randomBytes(8).toString("hex");
}

function realOrSame(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function underTemp(dir: string | undefined): boolean {
  if (dir === undefined || dir === "") return false;
  const real = realOrSame(dir);
  return [os.tmpdir(), realOrSame(os.tmpdir())].some((root) => real.startsWith(root.replace(/[\\/]+$/, "") + path.sep));
}

function questionFor(name: string): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(crypto.randomBytes(2).readUInt16BE(0), 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const labels = name.split(".").flatMap((label) => [Buffer.from([label.length]), Buffer.from(label, "latin1")]);
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
}

function directLookup(port: number): Lookup {
  const loopback = { address: "127.0.0.1", family: 4 };
  return (name) =>
    new Promise((resolve, reject) => {
      const socket = dgram.createSocket("udp4");
      const finish = (error: Error | null): void => {
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.close();
        if (error !== null) reject(error);
        else resolve(loopback);
      };
      const timer = setTimeout(() => {
        finish(Object.assign(new Error("no answer from 127.0.0.1:" + String(port)), { code: dns.TIMEOUT }));
      }, CHECK_LIMIT_MS);
      socket.once("error", finish);
      socket.once("message", () => {
        finish(null);
      });
      socket.send(questionFor(name), port, "127.0.0.1");
    });
}

export function envSeams(env: Readonly<Record<string, string | undefined>>, stateDir: string | undefined): EnvSeams {
  const forward = Number(env["LAHE_FORWARD_CHECK_PORT"]);
  const forwardPort = Number.isInteger(forward) && forward > 0 && forward < 65536 ? forward : null;
  const direct = /^127\.0\.0\.1:(\d{1,5})$/.exec(env["LAHE_NAME_CHECK_SERVER"] ?? "");
  if (underTemp(stateDir)) {
    return {
      ignored: [],
      ...(forwardPort === null ? {} : { forwardPort }),
      ...(direct === null ? {} : { lookup: directLookup(Number(direct[1])) })
    };
  }
  return {
    ignored: [
      ...(forwardPort === null ? [] : ["LAHE_FORWARD_CHECK_PORT"]),
      ...(direct === null ? [] : ["LAHE_NAME_CHECK_SERVER"])
    ]
  };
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
  let awaitedPath: Awaited | null = null;
  let awaitedName: Awaited | null = null;
  let abandon: (() => void) | null = null;
  let overdueLookups = 0;
  let forwardSilences = 0;
  let nameSilences = 0;
  let provedHere = false;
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

  if (namesOn && options.proved === true) {
    laheNames = { on: true, verified: true, reason: null };
    nameSilences = SILENCES_TO_OFF - 1;
    say(".lahe names: taken as verified, as the last helper left them, until the first check");
  }

  if (seams.ignored.length > 0) {
    say("ignoring " + seams.ignored.join(" and ") + ": test settings, honored only for a state folder under the temp folder");
  }

  function onRequest(request: unknown): void {
    if (request instanceof http.IncomingMessage && request.url === awaitedPath?.value) awaitedPath?.arrived();
  }
  const watched = options.pagesServers;
  for (const listener of watched) listener.prependListener("request", onRequest);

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

  function firstAnswer(
    ask: (settle: (answer: CheckAnswer) => void) => () => void,
    atDeadline: () => CheckAnswer = () => ({ is: "no-answer" })
  ): Promise<CheckAnswer> {
    return new Promise((resolve) => {
      let tidy: (() => void) | null = null;
      let done = false;
      const settle = (answer: CheckAnswer): void => {
        if (done) return;
        done = true;
        clearTimeout(deadline);
        abandon = null;
        tidy?.();
        resolve(answer);
      };
      const deadline = setTimeout(() => {
        settle(atDeadline());
      }, limitMs);
      deadline.unref();
      abandon = () => {
        settle({ is: "no-answer" });
      };
      tidy = ask(settle);
    });
  }

  function askThroughForward(): Promise<CheckAnswer> {
    const refuted: CheckAnswer = {
      is: "refuted",
      reason:
        "port 80 does not reach the pages port " +
        String(options.pagesPort) +
        "; addresses keep :" +
        String(options.pagesPort)
    };
    const pathName = FORWARD_PATH + fresh();
    return firstAnswer((settle) => {
      awaitedPath = {
        value: pathName,
        arrived: () => {
          settle({ is: "proved" });
        }
      };
      const request = http.get(
        { host: "127.0.0.1", port: forwardPort, path: pathName, headers: { host: "127.0.0.1" } },
        (response) => {
          response.resume();
          response.on("end", () => {
            settle(refuted);
          });
          response.on("close", () => {
            settle({ is: "no-answer" });
          });
        }
      );
      request.on("error", (error) => {
        settle(codeOf(error) === "ECONNREFUSED" ? refuted : { is: "no-answer" });
      });
      return () => {
        awaitedPath = null;
        request.destroy();
      };
    });
  }

  function refutedName(error: unknown): CheckAnswer {
    const code = codeOf(error);
    if (code === "EAI_AGAIN" || code === dns.TIMEOUT) return { is: "no-answer" };
    return { is: "refuted", reason: "this computer does not send .lahe lookups to Lahe (" + resolver + ")" };
  }

  function askForName(): Promise<CheckAnswer> {
    if (overdueLookups > 0) return Promise.resolve({ is: "no-answer" });
    const name = "check-" + fresh() + "." + ENDING;
    let seen = false;
    return firstAnswer(
      (settle) => {
        let pending = true;
        let overdue = false;
        awaitedName = {
          value: name,
          arrived: () => {
            seen = true;
          }
        };
        const looked = (answer: CheckAnswer): void => {
          pending = false;
          if (overdue) overdueLookups -= 1;
          settle(seen ? { is: "proved" } : answer);
        };
        new Promise<{ readonly address: string }>((resolve) => {
          resolve(lookup(name));
        }).then(
          () => {
            looked({
              is: "refuted",
              reason: "another program answers .lahe lookups on this computer, not Lahe's name server"
            });
          },
          (error: unknown) => {
            looked(refutedName(error));
          }
        );
        return () => {
          awaitedName = null;
          if (!pending) return;
          overdue = true;
          overdueLookups += 1;
        };
      },
      () => (seen ? { is: "proved" } : { is: "no-answer" })
    );
  }

  function isClosed(): boolean {
    return closed;
  }

  async function checkForward(): Promise<boolean> {
    if (!forwardOn) return false;
    const answer = await askThroughForward();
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
    const answer = await askForName();
    if (isClosed()) return false;
    switch (answer.is) {
      case "proved": {
        const first = !provedHere;
        nameSilences = 0;
        provedHere = true;
        return setLaheNames(true, null) || first;
      }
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
      onQuery: (name) => {
        if (name === awaitedName?.value) awaitedName.arrived();
      },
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
      setLaheNames(false, serverError);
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
      abandon?.();
      for (const listener of watched) listener.removeListener("request", onRequest);
      const open = server;
      server = null;
      await open?.close();
    },
    nameServerPort: () => server?.port() ?? null,
    laheProvedOn: () => (provedHere && laheNames.verified ? (server?.port() ?? null) : null),
    laheNamesVerified: () => laheNames.verified,
    printedPort: () => (portFree.verified ? 80 : options.pagesPort)
  };
}
