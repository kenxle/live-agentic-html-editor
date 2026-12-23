/*
 * read-when: Changing which addresses and ports the server listens on, or what stops it from starting.
 */

import http from "node:http";
import type { RequestListener, Server } from "node:http";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { createNoteOnce } from "../store/helper-log.ts";
import type { HelperLog } from "../store/helper-log.ts";

const IPV6_LOOPBACK = "::1";
const NO_IPV6: readonly unknown[] = ["EADDRNOTAVAIL", "EAFNOSUPPORT"];
const FURTHER = "further errors of the listening ports are not logged until the helper restarts";

export type ListenerKind = "api" | "pages";

export interface Bound {
  readonly port: number;
  readonly pagesPort: number;
}

export interface ListenerAddress {
  readonly kind: ListenerKind;
  readonly address: string;
  readonly port: number;
}

export class PortTaken extends Error {
  readonly code: string | null;
  readonly pagesPort: number | null;
  constructor(message: string, code: string | null, pagesPort: number | null) {
    super(message);
    this.code = code;
    this.pagesPort = pagesPort;
  }
}

export interface ListenersOptions {
  readonly host: string;
  readonly port: number;
  readonly pagesPort: number;
  readonly ipv6Loopback?: string | undefined;
  readonly answer: (kind: ListenerKind) => RequestListener;
  readonly log: HelperLog;
}

export interface Listeners {
  bind(): Promise<Bound>;
  servers(kind: ListenerKind): readonly Server[];
  addresses(): readonly ListenerAddress[];
  close(): Promise<void>;
}

interface Open {
  readonly kind: ListenerKind;
  readonly server: Server;
  readonly address: string;
  readonly port: number;
}

function codeOf(error: Error): string | null {
  return "code" in error && typeof error.code === "string" ? error.code : null;
}

function named(address: string, port: number): string {
  return (address.includes(":") ? "[" + address + "]" : address) + ":" + String(port);
}

function ended(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeAllConnections();
  });
}

export function createListeners(options: ListenersOptions): Listeners {
  const { host, log } = options;
  const ipv6 = options.ipv6Loopback ?? IPV6_LOOPBACK;
  const errors = createNoteOnce(log, FURTHER);
  const open: Open[] = [];

  function listen(kind: ListenerKind, address: string, port: number): Promise<number> {
    const server = http.createServer(options.answer(kind));
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, address, () => {
        const at = server.address();
        if (at === null || typeof at === "string") {
          reject(new Error("no port for " + named(address, port)));
          return;
        }
        server.removeListener("error", reject);
        server.on("error", (error) => {
          const line = "the " + kind + " port could not take a connection: " + (codeOf(error) ?? error.message);
          errors.say(line, line);
        });
        open.push({ kind, server, address: at.address, port: at.port });
        resolve(at.port);
      });
    });
  }

  function refused(message: string, code: string | null, pagesPort: number | null): PortTaken {
    log.helperLog(message);
    return new PortTaken(message, code, pagesPort);
  }

  async function listenBeside(kind: ListenerKind, port: number): Promise<void> {
    try {
      await listen(kind, ipv6, port);
    } catch (error) {
      const code = error instanceof Error ? codeOf(error) : null;
      if (NO_IPV6.includes(code)) {
        log.helperLog(
          "could not listen on " + named(ipv6, port) + " for the " + kind + " port (" + String(code) + "); still serving on 127.0.0.1"
        );
        return;
      }
      throw refused(
        "[" + ipv6 + "]:" + String(port) + " (the " + kind + " port on IPv6) is taken by another program" +
          (code === null || code === "EADDRINUSE" ? "" : " (" + code + ")") +
          ", so the helper did not start: a browser that tries ::1 first would reach that program",
        "LAHE_IPV6_TAKEN",
        kind === "pages" ? port : null
      );
    }
  }

  async function listenForPages(): Promise<number> {
    const wanted = options.pagesPort;
    try {
      return await listen("pages", DEFAULT_HOST, wanted);
    } catch (error) {
      const code = error instanceof Error ? codeOf(error) : null;
      throw refused(
        code === "EADDRINUSE"
          ? "the pages port " + String(wanted) + " is taken by another program, so the helper did not start"
          : "could not listen for pages on port " + String(wanted) + ": " + (error instanceof Error ? error.message : String(error)),
        code,
        wanted
      );
    }
  }

  async function close(): Promise<void> {
    await Promise.all(open.splice(0).map((one) => ended(one.server)));
  }

  return {
    async bind() {
      try {
        const port = await listen("api", host, options.port);
        if (host === DEFAULT_HOST) await listenBeside("api", port);
        const pagesPort = await listenForPages();
        await listenBeside("pages", pagesPort);
        return { port, pagesPort };
      } catch (error) {
        await close();
        throw error;
      }
    },
    servers: (kind) => open.flatMap((one) => (one.kind === kind ? [one.server] : [])),
    addresses: () => open.map(({ kind, address, port }) => ({ kind, address, port })),
    close
  };
}
