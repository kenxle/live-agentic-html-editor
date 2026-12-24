/*
 * read-when: Changing lahe serve --restart: who it says is interrupted, or how it replaces the running server.
 */

import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/helper-address.ts";
import { liveReviewerSentence, LIVE_WINDOW_MS, readLiveHolders } from "../../server/store/window-table.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import { LIMITS } from "../server/ask-server.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { ensureServer, replaceServer } from "../server/ensure-server.ts";
import { findServer, whyUnusable } from "../server/find-server.ts";
import type { FoundServer } from "../server/find-server.ts";
import { stopServer } from "../server/stop-server.ts";
import type { Installed, ServeArgs } from "./run-serve.ts";

const BECAUSE = "a person ran it with --restart";
const UNIDENTIFIED = " that this state directory cannot identify as its own helper. Stop it yourself, then run serve again.";

export type Restarted = { readonly state: "done"; readonly code: number } | { readonly state: "serve-here" };

function done(code: number): Restarted {
  return { state: "done", code };
}

async function makeRoom(dir: string, port: number, found: FoundServer, streams: Streams): Promise<Restarted> {
  const stopped = found.state === "ours" ? await stopServer(dir, BECAUSE) : null;
  if (stopped?.state === "stopped" || found.state === "none") return { state: "serve-here" };
  const something = "something is answering on " + DEFAULT_HOST + ":" + String(port) + UNIDENTIFIED;
  let why = something;
  if (found.state !== "ours") why = whyUnusable(dir, port, found);
  else if (stopped?.state === "silent") why = whyUnusable(dir, stopped.port, stopped);
  else if (stopped?.state === "failed") why = stopped.why;
  else if (stopped?.state === "not-ours") why = "refusing to stop an unverified pid from service.json";
  streams.err("lahe serve: " + why + "\n");
  return done(1);
}

export async function restart(
  args: ServeArgs,
  installed: Installed | null,
  streams: Streams,
  runner: CommandRunner | undefined
): Promise<Restarted> {
  const port = args.port ?? DEFAULT_PORT;
  const at = DEFAULT_HOST + ":" + String(port);
  const stateDir = stateDirFrom(args.stateDir);
  if (!stateDir.ok) {
    streams.err("lahe serve: " + stateDir.why + "\n");
    return done(1);
  }
  const { dir } = stateDir;
  const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
  if (found.state === "ours") {
    const holders = readLiveHolders(dir, LIVE_WINDOW_MS);
    if (holders.length > 0) streams.out("lahe serve: " + liveReviewerSentence(holders, { forced: true }) + "\n");
  }
  if (args.alwaysOn === true) return makeRoom(dir, port, found, streams);

  const how = {
    found,
    runner,
    serveArgs: [...args.reviews.flatMap((id) => ["--review", id]), ...args.origins.flatMap((origin) => ["--origin", origin])]
  };
  const ensured =
    found.state === "ours"
      ? await replaceServer(dir, port, found.health, BECAUSE, how)
      : await ensureServer(dir, port, how);
  if (ensured.state === "failed") {
    const why = ensured.because === "unidentified" ? "something is answering on " + at + UNIDENTIFIED : ensured.why;
    streams.err("lahe serve: " + why + "\n");
    return done(1);
  }
  streams.out(
    installed === null
      ? "lahe serve: restarted the helper on " + at + ". It runs in the background; `lahe status` shows it.\n"
      : "lahe serve: restarted through the login item " + installed.label + " on " + at + ".\n"
  );
  return done(0);
}
