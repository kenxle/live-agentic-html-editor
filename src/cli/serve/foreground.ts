/*
 * read-when: Changing how lahe serve runs the server in its own process, what a signal does to it, or what it says when the port is taken.
 */

import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/helper-address.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import type { RunningServer } from "../../server/main.ts";
import { visible } from "../../server/store/helper-log.ts";
import { helperPredatesSource, reasonSentence } from "../../server/system/source-stamp.ts";
import { LIMITS } from "../server/ask-server.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { findServer, whyUnusable } from "../server/find-server.ts";
import type { ServeArgs } from "./run-serve.ts";

const STOP_SIGNALS = [
  ["SIGTERM", 143],
  ["SIGINT", 130],
  ["SIGHUP", 129]
] as const;

async function whoHasThePort(args: ServeArgs, streams: Streams): Promise<number> {
  const port = args.port ?? DEFAULT_PORT;
  const stateDir = stateDirFrom(args.stateDir);
  if (!stateDir.ok) {
    streams.err("lahe serve: " + stateDir.why + "\n");
    return 1;
  }
  const found = await findServer(stateDir.dir, port, { startingMs: LIMITS.startingMs });
  if (found.state === "silent" || found.state === "starting") {
    streams.err("lahe serve: " + whyUnusable(stateDir.dir, port, found) + "\n");
    return 1;
  }
  if (found.state === "ours" || found.state === "other-folder") {
    streams.out(
      "lahe serve: a helper is already answering on " + DEFAULT_HOST + ":" + String(port) +
        " (api " + visible(found.health.api) + "). Nothing to do.\n"
    );
    if (helperPredatesSource(found.health.started_at).stale) {
      streams.out(
        "  " + reasonSentence(".") + "\n" +
          "  The next `lahe review` replaces it and says so, unless somebody has a review page open on\n" +
          "  it, in which case it is left alone and `lahe serve --restart` is how you replace it anyway.\n"
      );
    }
    return 0;
  }
  streams.err(
    "lahe serve: port " + String(port) + " is taken by something that is not a lahe helper. Free it, or run with --port <n> and put that port on the script tag.\n"
  );
  return 1;
}

function refused(error: unknown, args: ServeArgs, streams: Streams): Promise<number> {
  const why = error instanceof Error ? error.message : String(error);
  if (typeof error === "object" && error !== null && "pagesPort" in error && typeof error.pagesPort === "number") {
    streams.err("lahe serve: " + why + ". Free port " + String(error.pagesPort) + ", or set " + PAGES.PORT_ENV + " to another port.\n");
    return Promise.resolve(1);
  }
  if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") return whoHasThePort(args, streams);
  streams.err("lahe serve: " + why + "\n");
  return Promise.resolve(1);
}

function untilStopped(server: RunningServer, stoppedItself: Promise<number>): Promise<number> {
  return new Promise((resolve) => {
    let stopping = false;
    for (const [signal, code] of STOP_SIGNALS) {
      process.on(signal, () => {
        if (!stopping) {
          stopping = true;
          server.close().then(
            () => {
              resolve(0);
            },
            () => {
              resolve(1);
            }
          );
          return;
        }
        if (signal !== "SIGHUP") process.exit(code);
      });
    }
    void stoppedItself.then(resolve);
  });
}

export async function serveHere(args: ServeArgs, streams: Streams): Promise<number> {
  const { serve } = await import("../../server/main.ts");
  let selfStopped: (code: number) => void = () => undefined;
  const stoppedItself = new Promise<number>((resolve) => {
    selfStopped = resolve;
  });
  let server: RunningServer;
  try {
    server = await serve({
      port: args.port,
      stateDir: args.stateDir,
      reviews: args.reviews,
      origins: args.origins,
      alwaysOn: args.alwaysOn,
      onSelfStop: () => {
        selfStopped(0);
      }
    });
  } catch (error) {
    return refused(error, args, streams);
  }
  return untilStopped(server, stoppedItself);
}
