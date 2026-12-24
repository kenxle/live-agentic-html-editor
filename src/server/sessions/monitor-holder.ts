/*
 * read-when: Changing how a command tells a live monitor from a dead one whose process number another program has now.
 */

import childProcess from "node:child_process";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { processAlive } from "../system/process-alive.ts";
import { isListening, monitorAlive, pidAlive } from "./liveness.ts";
import type { ListeningStore } from "./liveness.ts";
import type { Heartbeat } from "./monitor-files.ts";

const LOOK_LIMIT_MS = 5000;
const CLOCK_SLACK_MS = 2000;

export type Ran = number | "ended" | "no-answer" | "cannot-tell";
export type RanFor = (pid: number) => Ran;

export interface HolderOptions {
  readonly nowMs: number;
  readonly alive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
  readonly ranFor?: RanFor | undefined;
}

export function runningFor(pid: number): Ran {
  if (process.platform === "win32") return "cannot-tell";
  let said: string;
  try {
    said = childProcess.execFileSync("ps", ["-o", "etime=", "-o", "stat=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: LOOK_LIMIT_MS,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ETIMEDOUT") return "no-answer";
    return processAlive(pid) ? "cannot-tell" : "ended";
  }
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)\s+(\S)/.exec(said.trim());
  if (match === null) return "cannot-tell";
  if (match[5] === "Z") return "ended";
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1, 5).map((part) => Number(part || 0));
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

export function stillRuns(pid: number, wroteAtMs: number, nowMs: number, ranFor: RanFor = runningFor): boolean | "cannot-tell" {
  const ran = ranFor(pid);
  if (typeof ran === "number") return nowMs - ran <= wroteAtMs + CLOCK_SLACK_MS;
  if (ran === "cannot-tell") return ran;
  return ran === "no-answer";
}

export function monitorHolds(beat: Heartbeat | null, rev: number, ownPid: number, options: HolderOptions): number | null {
  const pid = beat?.pid;
  if (beat === null || pid === undefined || pid === ownPid) return null;
  if (!monitorAlive(beat, rev, options.alive, options.bootedAtMs)) return null;
  const wroteAt = Date.parse(beat.at ?? "");
  if (Number.isNaN(wroteAt)) return null;
  const runs = stillRuns(pid, wroteAt, options.nowMs, options.ranFor);
  const holds = runs === "cannot-tell" ? options.nowMs - wroteAt <= MONITOR.HEARTBEAT_FRESH_MS : runs;
  return holds ? pid : null;
}

export function agentIsThere(
  store: ListeningStore,
  id: string,
  nowMs: number,
  options: Pick<HolderOptions, "bootedAtMs" | "ranFor"> = {}
): boolean {
  const wroteAt = Date.parse(store.readMonitor(id)?.at ?? "");
  const isItsMonitor = (pid: unknown): boolean =>
    typeof pid === "number" && pidAlive(pid) && stillRuns(pid, wroteAt, nowMs, options.ranFor) !== false;
  return isListening(store, id, nowMs, options.bootedAtMs, isItsMonitor);
}
