/*
 * read-when: Changing how a command stops the running server, or when it refuses to.
 */

import { readyOrNull } from "../../server/store/ready-reading.ts";
import type { Ready } from "../../server/store/ready-reading.ts";
import { realOrNull } from "../../server/store/real-paths.ts";
import type { Health } from "../../server/system/health-probe.ts";
import { runsAsUs } from "../../server/system/one-server.ts";
import { caller, note, pause } from "./ask-server.ts";
import { findServer } from "./find-server.ts";

export const STOP_WAIT_MS: number = 60000;

const LOOK_EVERY_MS = 50;

export type Stopped =
  | { readonly state: "stopped" }
  | { readonly state: "none" }
  | { readonly state: "not-ours" }
  | { readonly state: "silent"; readonly port: number; readonly why: string }
  | { readonly state: "failed"; readonly why: string };

function isThisServer(dir: string, ready: Ready, health: Health): boolean {
  const itsFolder = ready.state_dir === null || ready.state_dir === realOrNull(dir);
  return itsFolder && health.started_at === ready.started_at && runsAsUs(ready.pid);
}

function askToEnd(pid: number): string | null {
  try {
    process.kill(pid, "SIGTERM");
    return null;
  } catch (error) {
    if (!(error instanceof Error)) return String(error);
    return "code" in error && error.code === "ESRCH" ? null : error.message;
  }
}

export async function stopServer(dir: string, why: string, session?: string | null, only?: Health): Promise<Stopped> {
  const ready = readyOrNull(dir);
  if (ready === null) return { state: "none" };
  const found = await findServer(dir, ready.port);
  if (found.state === "silent" || found.state === "starting") return { state: "silent", port: ready.port, why: found.why };
  if (found.state === "none" || found.state === "stranger") return { state: "none" };
  if (found.state === "other-folder" || !isThisServer(dir, ready, found.health)) return { state: "not-ours" };
  if (only !== undefined && only.started_at !== ready.started_at) return { state: "not-ours" };
  note(dir, "stopping the helper (pid " + String(ready.pid) + "): " + caller(session) + " asked, because " + why);
  const refused = askToEnd(ready.pid);
  if (refused !== null) return { state: "failed", why: refused };
  const ends = Date.now() + STOP_WAIT_MS;
  while (runsAsUs(ready.pid)) {
    if (Date.now() >= ends) {
      return { state: "failed", why: "the helper did not stop within " + String(STOP_WAIT_MS / 1000) + " seconds" };
    }
    await pause(LOOK_EVERY_MS);
  }
  return { state: "stopped" };
}
