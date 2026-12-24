/*
 * read-when: Changing the order in which lahe serve checks, restarts and serves, or when it refuses to.
 */

import { startedByLoginItem, readStopMarker, stopMessage } from "../../server/system/stop-hold.ts";
import { installedFor, installedView } from "../../server/system/install-record.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { serveHere } from "./foreground.ts";
import { restart } from "./restart.ts";

export interface ServeArgs {
  readonly reviews: readonly string[];
  readonly origins: readonly string[];
  readonly restart?: true;
  readonly alwaysOn?: true;
  readonly port?: number;
  readonly stateDir?: string;
}

export interface ServeSeams {
  readonly runner?: CommandRunner | undefined;
}

export interface Installed {
  readonly record: JsonObject;
  readonly label: string;
}

function installedHere(args: ServeArgs): Installed | null {
  const found = stateDirFrom(args.stateDir);
  if (!found.ok) return null;
  const record = installedFor(found.dir, args.port ?? DEFAULT_PORT);
  return record === null ? null : { record, label: String(installedView(record).label) };
}

function stopHold(args: ServeArgs): string | null {
  const found = stateDirFrom(args.stateDir);
  const marker = found.ok ? readStopMarker(found.dir) : null;
  if (marker === null) return null;
  if (args.alwaysOn === true && startedByLoginItem(installedHere(args)?.record ?? null)) return null;
  return stopMessage(marker);
}

export async function runServe(args: ServeArgs, streams: Streams, seams: ServeSeams): Promise<number> {
  const held = stopHold(args);
  if (held !== null) {
    streams.err("lahe serve: " + held + "\n");
    return 1;
  }
  const installed = args.alwaysOn === true ? null : installedHere(args);
  if (installed !== null && args.restart !== true) {
    streams.err(
      "lahe serve: the login item " + installed.label + " runs the helper on this port (lahe install).\n" +
        "  `lahe serve --restart` restarts it through the login item; `lahe uninstall` goes back to serving by hand.\n"
    );
    return 1;
  }
  if (args.restart === true) {
    const restarted = await restart(args, installed, streams, seams.runner);
    if (restarted.state === "done") return restarted.code;
  }
  return serveHere(args, streams);
}
