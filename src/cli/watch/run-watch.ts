/*
 * read-when: Changing how a monitor starts: its session checks, its first heartbeat, its signals.
 */

import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import type { SessionRead, SessionStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";
import type { RanFor } from "../../server/sessions/monitor-holder.ts";
import { findJson, whyOf } from "../../server/store/found-file.ts";
import { monitorPath } from "../../server/store/state-dir.ts";
import type { Patience } from "../server/ask-server.ts";
import type { Streams } from "../server/command.ts";
import { drain } from "../status/drain.ts";
import type { Drained } from "../status/drain.ts";
import { createReviewIndex } from "../status/which-reviews.ts";
import { toldItems } from "./told-items.ts";
import type { WatchArgs } from "./watch-args.ts";
import { droppedLine, endFor, endWith, GOES_ON, watchLoop } from "./watch-loop.ts";
import type { HandOver, More } from "./watch-loop.ts";
import { watchedReviews } from "./watched-reviews.ts";
import { createWatchSet } from "./watch-set.ts";
import type { WatchSet, Watched } from "./watch-set.ts";

const BEAT_MS = MONITOR.INTERVAL_SECONDS * 1000;
const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

export interface QueuedWatch {
  readonly thread: string;
  readonly expected: ReadonlyMap<string, number>;
  readonly more: More;
  readonly handOver: HandOver;
  readonly onReady: () => void;
}

export interface WatchSeams {
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
  readonly drain?: ((one: Watched, patience: Patience) => Promise<Drained>) | undefined;
  readonly pid?: number | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly ranFor?: RanFor | undefined;
}

type Start = { readonly state: "watch"; readonly first: readonly Watched[] } | { readonly state: "end"; readonly code: number };

export function writeNow(text: string): void {
  fs.writeFileSync(1, text);
}

function sayingOnce(streams: Streams): (text: string, about?: string) => void {
  const said = new Set<string>();
  return (text, about = text) => {
    if (said.has(about)) return;
    said.add(about);
    streams.err(text);
  };
}

function printer(streams: Streams, sayOnce: (text: string) => void): HandOver {
  return (line) => {
    try {
      streams.out(line);
      return Promise.resolve(true);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EPIPE") return Promise.reject(error);
      sayOnce("lahe monitor: the line that says work is waiting could not be written: " + whyOf(error) + GOES_ON);
      return Promise.resolve(false);
    }
  };
}

function drainer(dir: string, nowMs: () => number): NonNullable<WatchSeams["drain"]> {
  const owned = watchedReviews(dir);
  return (one, patience) =>
    drain({
      dir,
      session: one.id,
      handoffRev: one.handoffRev,
      reader: "monitor",
      nowMs: nowMs(),
      owned,
      index: createReviewIndex(dir),
      patience
    });
}

function takeAlongOnSignal(set: WatchSet): () => void {
  const off = SIGNALS.map((signal) => {
    const end = (): void => {
      set.leave();
      stop();
      process.kill(process.pid, signal);
    };
    process.once(signal, end);
    return () => process.off(signal, end);
  });
  const stop = (): void => {
    for (const remove of off) remove();
  };
  return stop;
}

function keepBeating(set: WatchSet): { readonly wait: (ms: number) => Promise<void>; readonly stop: () => void } {
  let waiting: AbortController | null = null;
  const timer = setInterval(() => {
    if (set.beat().rival !== null) waiting?.abort();
  }, BEAT_MS);
  timer.unref();
  return {
    async wait(ms) {
      waiting = new AbortController();
      await sleep(ms, undefined, { signal: waiting.signal }).catch(() => undefined);
      waiting = null;
    },
    stop() {
      clearInterval(timer);
    }
  };
}

export async function runWatch(
  args: WatchArgs,
  dir: string,
  streams: Streams,
  queued?: QueuedWatch,
  seams: WatchSeams = {}
): Promise<number> {
  const store: SessionStore = createStore({ dir });
  const nowMs = seams.nowMs ?? Date.now;
  const sayOnce = sayingOnce(streams);
  const pause = seams.wait ?? ((ms: number) => sleep(ms));

  async function sessionOf(id: string): Promise<SessionRead | null> {
    for (;;) {
      try {
        return store.read(id);
      } catch (error) {
        sayOnce("lahe monitor: " + whyOf(error) + GOES_ON);
        await pause(BEAT_MS);
      }
    }
  }

  async function start(): Promise<Start> {
    const first: Watched[] = [];
    const closed: Watched[] = [];
    for (const id of args.sessions) {
      const session = await sessionOf(id);
      if (session === null) {
        streams.err("lahe monitor: unknown agent session " + JSON.stringify(id) + "\n");
        return { state: "end", code: CLI_EXIT.BAD_USAGE };
      }
      const one = { id, handoffRev: handoffRev(session) };
      if (one.handoffRev !== ((queued?.expected ?? args.handoffRevisions).get(id) ?? one.handoffRev)) {
        streams.err("lahe monitor: session " + id + " changed hands before its watcher started; skipping this stale request\n");
      } else (session.closed_at ? closed : first).push(one);
    }
    if (first.length > 0) {
      for (const one of closed) streams.err(droppedLine({ one, why: "closed" }, first));
      return { state: "watch", first };
    }
    const last = closed.at(-1);
    const code = last === undefined ? CLI_EXIT.SESSION_TAKEN_OVER : endWith({ one: last, why: "closed" }, streams);
    return { state: "end", code };
  }

  async function untilHeartbeatsCanBeRead(first: readonly Watched[]): Promise<void> {
    for (let looks = 0; looks < MONITOR.FRESH_INTERVALS; looks += 1) {
      const unread = first.map((one) => findJson(monitorPath(dir, one.id))).find((found) => found.state === "unreadable");
      if (unread === undefined) return;
      sayOnce("lahe monitor: " + unread.why + GOES_ON);
      await pause(BEAT_MS);
    }
  }

  const started = await start();
  if (started.state === "end") return started.code;
  await untilHeartbeatsCanBeRead(started.first);
  const set = createWatchSet({
    dir,
    store,
    first: started.first,
    pid: seams.pid ?? process.pid,
    nowMs,
    codexThread: queued?.thread,
    ranFor: seams.ranFor
  });
  const running = set.duplicate();
  if (running !== null) return endFor(running, streams);

  const stopSignals = takeAlongOnSignal(set);
  const beats = keepBeating(set);
  try {
    const { isWritten } = set.beat();
    if (queued !== undefined && !isWritten) {
      streams.err("lahe monitor: could not write the Codex watcher's heartbeat\n");
      return CLI_EXIT.BAD_USAGE;
    }
    queued?.onReady();
    return await watchLoop({
      dir,
      set,
      told: toldItems(dir, store),
      intervalMs: args.intervalSeconds * 1000,
      drain: seams.drain ?? drainer(dir, nowMs),
      handOver: queued?.handOver ?? printer(streams, sayOnce),
      queued: queued !== undefined,
      more: queued?.more,
      wait: seams.wait ?? beats.wait,
      sayOnce,
      streams
    });
  } finally {
    beats.stop();
    set.leave();
    stopSignals();
  }
}
