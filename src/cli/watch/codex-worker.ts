/*
 * read-when: Changing the process that watches for a Codex conversation, or when queued review work does not reach it.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { whyOf } from "../../server/store/found-file.ts";
import { stateDirFrom, streamsOf } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { createAttempts, QUEUE_LIMIT_MS, queueWake } from "./codex-queue.ts";
import type { Queued } from "./codex-queue.ts";
import { codexRegistry, isThreadId } from "./codex-registry.ts";
import type { CodexRegistry, Registry } from "./codex-registry.ts";
import { runWatch } from "./run-watch.ts";
import { parseWatch } from "./watch-args.ts";
import type { HandOver } from "./watch-loop.ts";
import { endingOf } from "./watch-set.ts";
import type { Watched } from "./watch-set.ts";

const LOCK_WAIT_MS = 40000;

export interface QueueSeams {
  readonly queue: (message: string) => Promise<Queued>;
  readonly nowMs: () => number;
}

function isOwned(store: Pick<SessionStore, "read">, one: Watched): boolean {
  try {
    return endingOf(store, one) === null;
  } catch {
    return false;
  }
}

function whatCodexSaid(answer: Exclude<Queued, { readonly state: "taken" }>): string {
  if (answer.state === "refused") return "Codex queue failed; feedback remains pending and will be retried locally: " + answer.why;
  return (
    "Codex was given the wake, and nobody can tell whether it took it (" + answer.why +
    "). Feedback remains pending, and Codex is asked again in 5 minutes."
  );
}

export function queueHandOver(
  registry: CodexRegistry,
  store: Pick<SessionStore, "read">,
  streams: Streams,
  seams: QueueSeams
): { readonly handOver: HandOver; readonly release: () => void } {
  const attempts = createAttempts();
  let unlock: (() => void) | null = null;
  let lastSaid: string | null = null;

  function say(line: string): void {
    if (line !== lastSaid) streams.err(line + "\n");
    lastSaid = line;
  }

  function release(): void {
    unlock?.();
    unlock = null;
  }

  function isStillOurs(current: Registry | null, watched: readonly Watched[]): boolean {
    if (current?.pid !== process.pid) return false;
    const isWatched = (one: Watched): boolean =>
      watched.some((other) => other.id === one.id && other.handoffRev === one.handoffRev);
    return watched.every((one) => isOwned(store, one)) && current.sessions.every((one) => isWatched(one) || !isOwned(store, one));
  }

  async function handOver(line: string, watched: readonly Watched[]): Promise<boolean> {
    if (!attempts.isDue(seams.nowMs())) return false;
    try {
      unlock = await registry.lock(LOCK_WAIT_MS);
      if (isStillOurs(registry.read(), watched)) {
        const answer = await seams.queue(line.trim());
        if (answer.state === "taken") return true;
        attempts.note(answer, seams.nowMs());
        say(whatCodexSaid(answer));
      }
    } catch (error) {
      say("lahe monitor: " + whyOf(error));
    }
    release();
    return false;
  }

  return { handOver, release };
}

export async function codexWorker(argv: readonly string[]): Promise<number> {
  const streams = streamsOf();
  const [thread, ...rest] = argv;
  const parsed = parseWatch(rest);
  if (!isThreadId(thread) || parsed.state !== "ok") {
    streams.err("lahe monitor: this Codex watcher was started with arguments it cannot use\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const found = stateDirFrom(parsed.args.stateDir);
  if (!found.ok) {
    streams.err("lahe monitor: " + found.why + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const registry = codexRegistry(found.dir, thread);
  const starting = registry.read();
  if (starting === null) {
    streams.err("lahe monitor: this Codex watcher was replaced\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const queue = queueHandOver(registry, createStore({ dir: found.dir }), streams, {
    queue: (message) => queueWake(thread, message, process.env, QUEUE_LIMIT_MS),
    nowMs: Date.now
  });
  try {
    return await runWatch(parsed.args, found.dir, streams, {
      thread,
      expected: new Map(starting.sessions.map((one) => [one.id, one.handoffRev])),
      more() {
        const current = registry.read();
        return current?.pid === process.pid ? current.sessions : "replaced";
      },
      onReady() {
        registry.write({ pid: process.pid, sessions: (registry.read() ?? starting).sessions });
        if (process.connected) process.send?.({ ready: true });
      },
      handOver: queue.handOver
    });
  } finally {
    queue.release();
  }
}

export function runFromCommandLine(argv: readonly string[]): void {
  codexWorker(argv).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write((error instanceof Error ? (error.stack ?? error.message) : String(error)) + "\n");
      process.exitCode = 1;
    }
  );
}

if (import.meta.main) runFromCommandLine(process.argv.slice(2));
