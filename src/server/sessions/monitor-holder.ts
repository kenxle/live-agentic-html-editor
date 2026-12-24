/*
 * read-when: Changing how a command tells a live monitor from a dead one whose process number another program has now.
 */

import childProcess from "node:child_process";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { processAlive } from "../system/process-alive.ts";
import { monitorAlive } from "./liveness.ts";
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

export function monitorHolds(beat: Heartbeat | null, rev: number, ownPid: number, options: HolderOptions): number | null {
  const pid = beat?.pid;
  if (beat === null || pid === undefined || pid === ownPid) return null;
  if (!monitorAlive(beat, rev, options.alive, options.bootedAtMs)) return null;
  const wroteAt = Date.parse(beat.at ?? "");
  if (Number.isNaN(wroteAt)) return null;
  const ran = (options.ranFor ?? runningFor)(pid);
  switch (ran) {
    case "ended":
      return null;
    case "no-answer":
      return pid;
    case "cannot-tell":
      return options.nowMs - wroteAt <= MONITOR.HEARTBEAT_FRESH_MS ? pid : null;
    default:
      return options.nowMs - ran > wroteAt + CLOCK_SLACK_MS ? null : pid;
  }
}
