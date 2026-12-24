/*
 * read-when: Changing how the server proves that port 80 or a .lahe name reaches it, or when a check says no, or gets no answer.
 */

import crypto from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import type { Lookup } from "./address-seams.ts";
import { ENDING } from "./name-server.ts";

export const FORWARD_PATH = "/.lahe-forward-check/";

export type CheckAnswer =
  | { readonly is: "proved" }
  | { readonly is: "refuted"; readonly reason: string }
  | { readonly is: "no-answer" };

interface Awaited {
  readonly value: string;
  readonly arrived: () => void;
}

export interface AddressChecks {
  readonly throughForward: () => Promise<CheckAnswer>;
  readonly forName: () => Promise<CheckAnswer>;
  readonly onRequest: (request: unknown) => void;
  readonly onQuery: (name: string) => void;
  readonly abandon: () => void;
}

export function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

function fresh(): string {
  return crypto.randomBytes(8).toString("hex");
}

export function createAddressChecks(options: {
  readonly pagesPort: number;
  readonly forwardPort: number;
  readonly lookup: Lookup;
  readonly resolver: string;
  readonly limitMs: number;
}): AddressChecks {
  const { forwardPort, lookup, resolver, limitMs } = options;
  let awaitedPath: Awaited | null = null;
  let awaitedName: Awaited | null = null;
  let abandon: (() => void) | null = null;
  let overdueLookups = 0;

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

  return {
    throughForward: askThroughForward,
    forName: askForName,
    onRequest(request) {
      if (request instanceof http.IncomingMessage && request.url === awaitedPath?.value) awaitedPath?.arrived();
    },
    onQuery(name) {
      if (name === awaitedName?.value) awaitedName.arrived();
    },
    abandon() {
      abandon?.();
    }
  };
}
