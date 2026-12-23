/*
 * read-when: Changing what happens when a second server is started on a state folder that has one.
 */

import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { readyOrNull } from "../store/ready-reading.ts";
import { realOrNull } from "../store/real-paths.ts";
import { askHealth } from "./health-probe.ts";

const ASK_MS = 1000;
const ANSWERS_TO_PROVE = 2;

export interface OtherServer {
  readonly port: number;
  readonly pid: number;
}

export function runsAsUs(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

export async function otherServerOf(dir: string, stateId: string | null, port: number): Promise<OtherServer | null> {
  const ready = readyOrNull(dir);
  if (ready === null || stateId === null || ready.port === port || ready.state_dir !== realOrNull(dir)) return null;
  if (ready.pid === process.pid || !runsAsUs(ready.pid)) return null;
  const signal = AbortSignal.timeout(ASK_MS);
  for (let answers = 0; answers < ANSWERS_TO_PROVE; answers += 1) {
    const health = await askHealth(DEFAULT_HOST, ready.port, signal);
    if (health?.state_id !== stateId || health.started_at !== ready.started_at) return null;
  }
  return { port: ready.port, pid: ready.pid };
}
